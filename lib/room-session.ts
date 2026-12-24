import { measureSync } from "./sync-metrics.ts";
import type { RemoteItem } from "./board-document.ts";
import { pollDelay } from "./board-document.ts";
import { BOARD_WIRE, decodePacket, readSync, type MotionPatch } from "./board-wire.ts";
import type { Signal } from "./realtime.ts";

export type Person = {
  id: string;
  name: string;
  color: string;
  x: number | null;
  y: number | null;
  preview: import("./board").BoardItem | null;
};
type Snapshot = {
  full: boolean;
  items: RemoteItem[];
  patch?: MotionPatch;
  base?: number;
  room: { id: string; generation: number; revision: number; title: string; ink_limit: number; reserve_units?: number };
};
export type SyncReply = Snapshot & {
  protocol?: number;
  events?: boolean;
  ticket?: string;
  previous?: string;
  draftScope?: string;
  people: Person[];
  signals: { seq: number; sender: string; payload: Signal["payload"] }[];
  time: number;
};
type RequestState = {
  client: string;
  cursor: number;
  generation: number | null;
  name: string;
  color: string;
  x?: number;
  y?: number;
  signal_cursor: number;
  draftTicket?: string;
};
type Options = {
  room: string;
  state: () => RequestState;
  users: () => { count: number; linking: boolean };
  // Capture pending keys before fetching to prevent an old response from
  // overwriting an edit that completed while the request was in flight.
  capture: () => (data: Snapshot) => boolean;
  receive: (data: SyncReply) => Promise<void>;
  presence: (data: SyncReply) => void;
  status: (connected: boolean) => void;
  expired: () => void;
  missing: () => void;
  reset: () => void;
};

// WebSocket is an optional low-latency path. HTTP always owns presence,
// signalling, gap recovery, initial sync and clients on older servers.
export function startRoomSession(options: Options) {
  const endpoint = "/api/board/" + options.room;
  let timer: ReturnType<typeof setTimeout>,
    busy = false,
    requested = false,
    stopped = false;
  let wanted = 0;
  let failures = 0,
    linkingSince = 0,
    lastHeartbeat = 0,
    lastName = "",
    v4 = false;
  let active: AbortController | undefined,
    waiting = false;
  let socket: WebSocket | undefined,
    reconnectAt = 0;
  const outgoing: Signal[] = [];
  function now(revision?: number) {
    if (stopped || (revision !== undefined && revision <= options.state().cursor)) return;
    if (revision !== undefined) {
      if (revision <= wanted) return;
      wanted = revision;
    }
    clearTimeout(timer);
    if (busy) {
      requested = true;
      if (waiting) active?.abort();
    } else {
      requested = true;
      void sync();
    }
  }
  function connect() {
    if (stopped || socket || Date.now() < reconnectAt || typeof WebSocket === "undefined") return;
    try {
      const url = new URL(endpoint + "/events", location.href);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(url);
      socket = ws;
      ws.binaryType = "arraybuffer";
      ws.onopen = () => {
        measureSync("connection", undefined, { transport: "ws" });
        now();
      };
      ws.onclose = () => {
        if (socket !== ws) return;
        socket = undefined;
        measureSync("connection", undefined, { transport: "http" });
        reconnectAt = Date.now() + 3000;
        now();
      };
      ws.onmessage = (e) => {
        if (stopped || ws !== socket) return;
        try {
          if (typeof e.data === "string") {
            now(JSON.parse(e.data).revision);
            return;
          }
          const bytes = e.data as ArrayBuffer;
          const d: Snapshot =
            new Uint8Array(bytes)[0] === 123
              ? JSON.parse(new TextDecoder().decode(bytes))
              : decodePacket(bytes, "items");
          const state = options.state();
          if (d.room.revision <= state.cursor) return;
          if (
            d.room.id !== options.room ||
            d.base !== state.cursor ||
            state.cursor < 0 ||
            state.generation !== d.room.generation ||
            d.full
          ) {
            now();
            return;
          }
          if (!options.capture()(d)) {
            options.reset();
            now();
          }
        } catch {
          now();
        }
      };
    } catch {
      reconnectAt = Date.now() + 10000;
    }
  }
  async function sync() {
    if (stopped) return;
    if (busy) {
      requested = true;
      return;
    }
    const urgent = requested;
    busy = true;
    requested = false;
    const state = options.state(),
      merge = options.capture();
    const signals = outgoing.splice(0, 24);
    const heartbeat = Date.now() - lastHeartbeat > 1800 || state.name !== lastName || state.cursor < 0;
    const streaming = socket?.readyState === 1;
    waiting =
      v4 &&
      !streaming &&
      !urgent &&
      !signals.length &&
      !heartbeat &&
      !!linkingSince &&
      Date.now() - linkingSince >= 5000 &&
      !document.hidden;
    active = new AbortController();
    try {
      const r = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: BOARD_WIRE },
        body: JSON.stringify({
          ...state,
          op: "sync",
          protocol: 4,
          heartbeat,
          signals,
          wait: waiting,
          live_separate: true,
        }),
        signal: AbortSignal.any([active.signal, AbortSignal.timeout(10000)]),
      });
      // A previous room can finish responding as this tab switches boards.
      if (stopped) return;
      if (!r.ok) {
        if (r.status === 401) {
          dispose();
          options.expired();
          return;
        }
        if (r.status === 404) options.missing();
        throw Error();
      }
      const d = await readSync<SyncReply>(r);
      if (stopped) return;
      if (state.cursor < 0) measureSync("connection", undefined, { transport: "http" });
      v4 = d.protocol === 4;
      if (heartbeat) {
        lastHeartbeat = Date.now();
        lastName = state.name;
      }
      const cursor = options.state().cursor;
      // An authoritative push may have overtaken the HTTP response.
      if (cursor === state.cursor) {
        await options.receive(d);
        if (stopped) return;
        if (options.state().cursor === cursor && !merge(d)) {
          options.reset();
          requested = true;
        }
      } else if (d.room.revision > cursor) requested = true;
      if (options.state().cursor >= wanted) wanted = 0;

      options.presence(d);
      if (d.events) connect();
      failures = 0;
      options.status(true);
    } catch {
      if (stopped) return;
      outgoing.unshift(...signals);
      if (!active?.signal.aborted) {
        failures++;
        options.status(false);
      }
    } finally {
      busy = false;
      waiting = false;
      if (!stopped) {
        const { count, linking } = options.users();
        linkingSince = linking ? linkingSince || Date.now() : 0;
        const elapsed = linking ? Date.now() - linkingSince : null;
        const stream = socket?.readyState === 1;
        const fast = v4 && elapsed !== null && elapsed >= 5000 && !document.hidden;
        const delay = pollDelay(failures, requested || outgoing.length > 0, count, elapsed);
        timer = setTimeout(
          sync,
          failures || !delay || document.hidden
            ? delay
            : stream && (!linking || fast)
              ? 1100
              : fast
                ? 0
                : delay,
        );
      }
    }
  }
  const wake = () => {
    if (!document.hidden) now();
  };
  function dispose() {
    stopped = true;
    clearTimeout(timer);
    active?.abort();
    const old = socket;
    socket = undefined;
    old?.close();
    document.removeEventListener("visibilitychange", wake);
  }
  document.addEventListener("visibilitychange", wake);
  void sync();
  return {
    dispose,
    now,
    signal(s: Signal) {
      if (!stopped && outgoing.length < 150) {
        outgoing.push(s);
        now();
      }
    },
  };
}
