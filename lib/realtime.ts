import { measureSync } from "./sync-metrics.ts";
import type { BoardItem, Point } from "./board";
import { MAX_STROKE_POINTS, encodeStroke, strokeFrames, StrokeAssembler } from "./stroke-codec.ts";
export type Signal = {
  key: string;
  to: string;
  payload: {
    type: "offer" | "answer" | "candidate";
    session: string;
    sdp?: string;
    candidate?: RTCIceCandidateInit;
  };
};
type Peer = {
  pc: RTCPeerConnection;
  channel?: RTCDataChannel;
  session: string;
  jobs: { id: string; frames: ArrayBuffer[]; next: number }[];
  queued: number;
  candidates: RTCIceCandidateInit[];
  started: number;
  pendingRevision?: number;
};
type LegacyInk = {
  type: "ink";
  id: string;
  offset: number;
  points: Point[];
  style: Pick<BoardItem, "color" | "size" | "x" | "y" | "pressure" | "brush">;
};
export type DragPreview = {
  type: "drag";
  ids: string[];
  dx: number;
  dy: number;
  base: number;
  generation: number;
  seq: number;
};
type WirePacket =
  | DragPreview
  | LegacyInk
  | { type: "done" | "cancel"; id: string }
  | { type: "cursor"; x: number; y: number }
  | { type: "ping" | "pong"; at: number }
  | { type: "received"; transfer: number }
  | { type: "saved"; revision?: number };
const validId = (v: unknown): v is string => typeof v === "string" && /^[\w-]{1,80}$/.test(v);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1e7;
/** Only completed objects are exposed to the renderer, including legacy clients. */
export class RemoteInk {
  entries = new Map<string, { item: BoardItem; seen: number }>();
  generation = 0;
  private revision = -1;
  private roomGeneration = -1;
  setDocument(generation: number, revision: number) {
    if (generation !== this.roomGeneration) this.clear();
    this.roomGeneration = generation;
    this.revision = revision;
    for (const [id, { item }] of this.entries) if ((item.previewBase ?? -1) < revision) this.remove(id);
  }
  private assembling = new StrokeAssembler();
  private legacy = new Map<string, { item: BoardItem; seen: number }>();
  receiveFrame(peer: string, buffer: ArrayBuffer, now = Date.now()) {
    const result = this.assembling.receive(peer, buffer, now);
    if (!result) return null;
    if (
      this.roomGeneration >= 0 &&
      (result.item.previewGeneration !== this.roomGeneration ||
        result.item.previewBase === undefined ||
        result.item.previewBase < this.revision)
    )
      return null;
    this.entries.set(result.item.id, { item: result.item, seen: now });
    this.generation++;
    return result;
  }
  receive(peer: string, packet: WirePacket, now = Date.now()) {
    if (!packet || !("id" in packet) || !validId(packet.id)) return false;
    const key = peer + ":" + packet.id;
    if (packet.type === "cancel") {
      this.legacy.delete(key);
      return this.remove(packet.id);
    }
    if (this.roomGeneration >= 0) return false;
    if (packet.type === "done") {
      const e = this.legacy.get(key);
      if (!e) return false;
      this.legacy.delete(key);
      this.entries.set(e.item.id, { item: e.item, seen: now });
      this.generation++;
      return true;
    }
    if (
      packet.type !== "ink" ||
      !Number.isSafeInteger(packet.offset) ||
      packet.offset < 0 ||
      !Array.isArray(packet.points) ||
      packet.points.length > 128 ||
      packet.points.some((p) => !Array.isArray(p) || p.length !== 3 || !p.every(finite))
    )
      return false;
    const s = packet.style;
    if (
      !s ||
      !/^#[a-fA-F0-9]{6}$/.test(s.color) ||
      !finite(s.size) ||
      s.size < 1 ||
      s.size > 100 ||
      !finite(s.x) ||
      !finite(s.y)
    )
      return false;
    let e = this.legacy.get(key);
    if (!e) {
      if (packet.offset !== 0 || this.legacy.size >= 32) return false;
      e = {
        item: {
          id: packet.id,
          kind: "stroke",
          x: s.x,
          y: s.y,
          size: s.size,
          color: s.color,
          pressure: false,
          brush: s.brush === "highlighter" ? "highlighter" : "pen",
          points: [],
        },
        seen: now,
      };
      this.legacy.set(key, e);
    }
    const pts = e.item.points!;
    if (packet.offset > pts.length || packet.offset + packet.points.length > MAX_STROKE_POINTS) return false;
    pts.push(
      ...packet.points.slice(Math.max(0, pts.length - packet.offset)).map((p) => [p[0], p[1], 0.5] as Point),
    );
    e.seen = now;
    return false;
  }
  acknowledge(items: ReadonlyMap<string, BoardItem>) {
    for (const [id, e] of this.entries) {
      const stored = items.get(id);
      if (
        stored &&
        (stored.version !== undefined ||
          this.roomGeneration >= 0 ||
          (e.item.commit
            ? stored.commit === e.item.commit
            : stored.x === e.item.x &&
              stored.y === e.item.y &&
              stored.points?.length === e.item.points?.length))
      ) {
        this.entries.delete(id);
        this.generation++;
      }
    }
  }
  remove(id: string) {
    const removed = this.entries.delete(id);
    if (removed) this.generation++;
    return removed;
  }
  has(id: string) {
    return this.entries.has(id);
  }
  values(now = Date.now()) {
    for (const [id, e] of this.entries)
      if (now - e.seen > 60000) {
        this.entries.delete(id);
        this.generation++;
      }
    for (const [key, e] of this.legacy) if (now - e.seen > 15000) this.legacy.delete(key);
    return [...this.entries.values()].map((e) => e.item);
  }
  clear() {
    this.entries.clear();
    this.legacy.clear();
    this.assembling.clear();
    this.generation++;
  }
}
export class RealtimeInk {
  readonly ink = new RemoteInk();
  readonly self: string;
  private peers = new Map<string, Peer>();
  private early = new Map<string, RTCIceCandidateInit[]>();
  private stopped = false;
  private lastCursor = 0;
  private lastPing = 0;
  private lastXY = "";
  private rtt: number | null = null;
  private delivery: number | null = null;
  private transfer = 0;
  private deliveries = new Map<string, number>();
  private signal: (s: Signal) => void;
  private changed: () => void;
  private cursor: (id: string, x: number, y: number) => void;
  private status: (peers: number, rtt: number | null, delivery: number | null) => void;
  private refresh: (revision?: number) => void;
  private dragSequence = 0;
  private lastDrag = -Infinity;
  private lastSequence = new Map<string, number>();
  onDrag?: (peer: string, drag: DragPreview) => void;
  private skipped = 0;
  get skippedTransfers() {
    return this.skipped;
  }
  private retryPeersAt = 0;
  private peerFactory: () => RTCPeerConnection;
  private supported: boolean;
  constructor(
    self: string,
    signal: (s: Signal) => void,
    changed: () => void,
    cursor: (id: string, x: number, y: number) => void,
    status: (peers: number, rtt: number | null, delivery: number | null) => void,
    refresh: (revision?: number) => void = () => {},
    factory?: () => RTCPeerConnection,
  ) {
    this.self = self;
    this.signal = signal;
    this.changed = changed;
    this.cursor = cursor;
    this.status = status;
    this.refresh = refresh;
    this.supported = !!factory || typeof RTCPeerConnection !== "undefined";
    this.peerFactory =
      factory || (() => new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }] }));
  }
  private report() {
    this.status(
      [...this.peers.values()].filter((p) => p.channel?.readyState === "open").length,
      this.rtt,
      this.delivery,
    );
  }
  isConnected(id: string) {
    return this.peers.get(id)?.channel?.readyState === "open";
  }
  private send(peer: Peer, packet: WirePacket) {
    const c = peer.channel;
    if (c?.readyState !== "open" || c.bufferedAmount > 262144) return false;
    try {
      c.send(JSON.stringify(packet));
      return true;
    } catch {
      return false;
    }
  }
  private flush(peer: Peer) {
    const c = peer.channel;
    if (c?.readyState !== "open") return;
    if (
      peer.pendingRevision !== undefined &&
      this.send(peer, { type: "saved", revision: peer.pendingRevision })
    )
      peer.pendingRevision = undefined;
    while (peer.jobs.length && c.bufferedAmount < 131072) {
      const job = peer.jobs[0];
      try {
        const frame = job.frames[job.next];
        c.send(frame);
        peer.queued -= frame.byteLength;
        job.next++;
        if (job.next === job.frames.length) peer.jobs.shift();
      } catch {
        return;
      }
    }
  }
  private wire(id: string, peer: Peer, c: RTCDataChannel) {
    if (!this.currentPeer(id, peer)) return;
    peer.channel = c;
    const active = () => this.currentPeer(id, peer) && peer.channel === c;
    c.binaryType = "arraybuffer";
    c.bufferedAmountLowThreshold = 65536;
    c.onbufferedamountlow = () => { if (active()) this.flush(peer); };
    c.onopen = () => {
      if (!active()) return;
      this.flush(peer);
      this.report();
    };
    c.onclose = () => { if (active()) this.report(); };
    c.onmessage = (e) => {
      if (!active()) return;
      if (e.data instanceof ArrayBuffer) {
        const result = this.ink.receiveFrame(id, e.data);
        if (result) {
          measureSync("preview", result.item.commit, { transport: "rtc" });
          this.changed();
          this.send(peer, { type: "received", transfer: result.transfer });
        }
        return;
      }
      if (typeof e.data !== "string" || e.data.length > 20000) return;
      try {
        const p = JSON.parse(e.data) as WirePacket;
        if (p.type === "ping" && Number.isFinite(p.at)) {
          this.send(peer, { type: "pong", at: p.at });
          return;
        }
        if (p.type === "pong" && Number.isFinite(p.at)) {
          const elapsed = performance.now() - p.at;
          if (elapsed >= 0 && elapsed < 10000) {
            this.rtt = Math.round(this.rtt === null ? elapsed : this.rtt * 0.65 + elapsed * 0.35);
            this.report();
          }
          return;
        }
        if (p.type === "received" && Number.isInteger(p.transfer)) {
          const key = id + ":" + p.transfer,
            start = this.deliveries.get(key);
          if (start !== undefined) {
            this.delivery = Math.max(0, Math.round(performance.now() - start));
            this.deliveries.delete(key);
            this.report();
          }
          return;
        }
        if (p.type === "saved") {
          this.refresh(Number.isSafeInteger(p.revision) ? p.revision : undefined);
          return;
        }
        if (p.type === "drag") {
          if (
            !Number.isSafeInteger(p.seq) ||
            p.seq <= (this.lastSequence.get(id) ?? -1) ||
            !finite(p.dx) ||
            !finite(p.dy) ||
            !Number.isSafeInteger(p.base) ||
            !Number.isSafeInteger(p.generation) ||
            !Array.isArray(p.ids) ||
            p.ids.length > 400 ||
            !p.ids.every(validId)
          )
            return;
          this.lastSequence.set(id, p.seq);
          this.onDrag?.(id, p);
          return;
        }
        if (p.type === "cursor" && finite(p.x) && finite(p.y)) {
          this.cursor(id, p.x, p.y);
          return;
        }
        if (this.ink.receive(id, p)) this.changed();
      } catch {}
    };
    if (c.readyState === "open") this.report();
  }
  private currentPeer(id: string, peer: Peer) {
    return !this.stopped && this.peers.get(id) === peer;
  }
  private disconnect(id: string, peer: Peer) {
    if (this.peers.get(id) !== peer) return;
    // Drop identity first. Closing can trigger more queued callbacks.
    this.peers.delete(id);
    this.lastSequence.delete(id);
    peer.pc.close();
    this.report();
  }
  private create(id: string, session: string, initiator: boolean) {
    const old = this.peers.get(id);
    if (old) this.disconnect(id, old);
    const pc = this.peerFactory();
    const peer: Peer = {
      pc,
      session,
      jobs: [],
      queued: 0,
      candidates: this.early.get(id + ":" + session) || [],
      started: Date.now(),
    };
    this.early.delete(id + ":" + session);
    this.peers.set(id, peer);
    pc.onicecandidate = (e) => {
      if (e.candidate && this.currentPeer(id, peer))
        this.signal({
          key: crypto.randomUUID(),
          to: id,
          payload: { type: "candidate", session, candidate: e.candidate.toJSON() },
        });
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") {
        this.disconnect(id, peer);
      }
    };
    pc.ondatachannel = (e) => this.wire(id, peer, e.channel);
    if (initiator) {
      try {
        this.wire(id, peer, pc.createDataChannel("ink", { ordered: true }));
      } catch (error) {
        this.disconnect(id, peer);
        throw error;
      }
    }
    return peer;
  }
  syncPeers(ids: string[]) {
    if (this.stopped || !this.supported) return;
    const live = new Set(ids);
    for (const [id, p] of this.peers) {
      if (!live.has(id) || (!this.isConnected(id) && Date.now() - p.started > 18000)) {
        this.disconnect(id, p);
      }
    }
    if (Date.now() < this.retryPeersAt) return;
    for (const id of ids.slice(0, 16)) {
      if (this.self >= id || this.peers.has(id) || !validId(id)) continue;
      const session = crypto.randomUUID();
      let peer: Peer;
      try {
        peer = this.create(id, session, true);
      } catch {
        // The browser may expose WebRTC but refuse new connections. The
        // server synchronizer must still finish processing this snapshot.
        this.retryPeersAt = Date.now() + 5000;
        return;
      }
      void (async () => {
        try {
          await peer.pc.setLocalDescription(await peer.pc.createOffer());
          if (!this.currentPeer(id, peer)) return;
          this.signal({
            key: crypto.randomUUID(),
            to: id,
            payload: { type: "offer", session, sdp: peer.pc.localDescription!.sdp },
          });
        } catch {
          this.disconnect(id, peer);
        }
      })();
    }
  }
  async receiveSignal(from: string, payload: Signal["payload"]) {
    if (this.stopped || !validId(from) || !validId(payload.session) || !this.supported) return;
    try {
      let peer = this.peers.get(from);
      if (payload.type === "offer") {
        if (this.self < from || typeof payload.sdp !== "string") return;
        if (peer?.session === payload.session) return;
        peer = this.create(from, payload.session, false);
        await peer.pc.setRemoteDescription({ type: "offer", sdp: payload.sdp });
        for (const c of peer.candidates.splice(0)) await peer.pc.addIceCandidate(c);
        await peer.pc.setLocalDescription(await peer.pc.createAnswer());
        if (!this.currentPeer(from, peer)) return;
        this.signal({
          key: crypto.randomUUID(),
          to: from,
          payload: { type: "answer", session: payload.session, sdp: peer.pc.localDescription!.sdp },
        });
      } else if (
        payload.type === "answer" &&
        peer?.session === payload.session &&
        typeof payload.sdp === "string" &&
        peer.pc.signalingState === "have-local-offer"
      ) {
        await peer.pc.setRemoteDescription({ type: "answer", sdp: payload.sdp });
        for (const c of peer.candidates.splice(0)) await peer.pc.addIceCandidate(c);
      } else if (payload.type === "candidate" && payload.candidate) {
        if (peer?.session === payload.session) {
          if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(payload.candidate);
          else if (peer.candidates.length < 40) peer.candidates.push(payload.candidate);
        } else {
          const key = from + ":" + payload.session;
          if (this.early.size > 40) this.early.clear();
          const list = this.early.get(key) || [];
          if (list.length < 40) list.push(payload.candidate);
          this.early.set(key, list);
        }
      }
    } catch {
      /* A stale negotiation is retried by peer discovery. */
    }
  }
  tick(now: number, pos: Point | null) {
    if (this.stopped) return;
    if (pos && now - this.lastCursor > 40) {
      const key = pos[0] + "," + pos[1];
      if (key !== this.lastXY) {
        for (const p of this.peers.values()) this.send(p, { type: "cursor", x: pos[0], y: pos[1] });
        this.lastXY = key;
      }
      this.lastCursor = now;
    }
    if (now - this.lastPing > 2000) {
      this.lastPing = now;
      for (const p of this.peers.values()) this.send(p, { type: "ping", at: performance.now() });
      for (const [key, t] of this.deliveries) if (performance.now() - t > 15000) this.deliveries.delete(key);
    }
  }
  finish(item: BoardItem, buffer?: ArrayBuffer) {
    if (this.stopped || ![...this.peers.values()].some((p) => p.channel?.readyState === "open")) return;
    const transfer = ++this.transfer >>> 0,
      frames = strokeFrames(buffer || encodeStroke(item), transfer),
      bytes = frames.reduce((sum, b) => sum + b.byteLength, 0),
      now = performance.now();
    for (const [id, p] of this.peers) {
      if (p.channel?.readyState !== "open") continue;
      if (p.queued + bytes > 2097152) {
        this.skipped++;
        continue;
      }
      p.jobs.push({ id: item.id, frames, next: 0 });
      p.queued += bytes;
      this.deliveries.set(id + ":" + transfer, now);
      this.flush(p);
    }
  }
  drag(ids: string[], dx: number, dy: number, base: number, generation: number) {
    const now = performance.now();
    if (ids.length && (now - this.lastDrag < 40 || ids.length > 400)) return;
    if (ids.length && ids.reduce((sum, id) => sum + id.length + 3, 0) > 19000) return;
    this.lastDrag = ids.length ? now : -Infinity;
    const frame: DragPreview = { type: "drag", ids, dx, dy, base, generation, seq: ++this.dragSequence };
    for (const p of this.peers.values()) if ((p.channel?.bufferedAmount ?? 0) < 65536) this.send(p, frame);
  }
  saved(revision?: number) {
    for (const p of this.peers.values()) {
      if (!this.send(p, { type: "saved", revision }) && revision !== undefined)
        p.pendingRevision = Math.max(p.pendingRevision ?? 0, revision);
    }
  }
  cancel(id: string) {
    for (const p of this.peers.values()) {
      p.jobs = p.jobs.filter((job) => {
        if (job.id !== id) return true;
        p.queued -= job.frames.slice(job.next).reduce((sum, b) => sum + b.byteLength, 0);
        return false;
      });
      this.send(p, { type: "cancel", id });
    }
  }
  dispose() {
    this.stopped = true;
    for (const p of this.peers.values()) p.pc.close();
    this.peers.clear();
    this.early.clear();
    this.lastSequence.clear();
    this.ink.clear();
    this.deliveries.clear();
    this.report();
  }
}
