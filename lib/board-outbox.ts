import { measureSync, syncMetricsEnabled } from "./sync-metrics.ts";
import { BOARD_WIRE, encodePacket, MAX_BATCH_BYTES } from "./board-wire.ts";
import type { Command, QueuedCommand } from "./board-command";
import { STROKE_MIME } from "./stroke-codec.ts";

export type PendingWrite = {
  body: QueuedCommand;
  key?: string;
  packed?: ArrayBuffer;
  created: number;
  failure?: string;
};
// Keep locally queued operations ordered across clock corrections.
export function prepareWrite(
  body: Command,
  generation: number,
  previous: number,
  key?: string,
  packed?: ArrayBuffer,
): PendingWrite {
  const operationId = typeof body.operationId === "string" ? body.operationId : crypto.randomUUID();
  const created = Math.max(previous + 1, Date.now());
  const payload =
    packed && body.op === "put" && body.expected ? { op: "put" as const, expected: body.expected } : body;
  return {
    body: { ...payload, generation, operationId },
    key,
    packed,
    created,
  };
}

type Stored = PendingWrite & { scope: string; id: string };
const maxAge = 12 * 60 * 60 * 1000; // Shorter than the server's 24-hour receipt retention.
let database: Promise<IDBDatabase> | undefined;
function open() {
  if (!database)
    database = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("trilk-board-outbox", 1);
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore("writes", { keyPath: "id" });
        store.createIndex("scope", "scope");
        store.createIndex("created", "created");
      };
      let blocked = false;
      request.onblocked = () => {
        blocked = true;
        database = undefined;
        reject(Error("Закройте старые вкладки доски"));
      };
      request.onerror = () => {
        database = undefined;
        reject(request.error);
      };
      request.onsuccess = () => {
        const db = request.result;
        if (blocked) {
          db.close();
          return;
        }
        db.onversionchange = () => {
          db.close();
          database = undefined;
        };
        db.onclose = () => {
          database = undefined;
        };
        resolve(db);
      };
    });
  return database.catch((error) => {
    database = undefined;
    throw error;
  });
}

async function transaction<T>(action: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction("writes", "readwrite");
    const request = action(tx.objectStore("writes"));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
  });
}

export function withinReplayWindow(write: PendingWrite) {
  // A clock correction can make an expired write look new. Leave uncertain
  // drafts for explicit export. Allow small skew and the monotonic write clock.
  const age = Date.now() - write.created;
  return Number.isSafeInteger(write.created) && age >= -300_000 && age < maxAge;
}

export async function localWrites(scope: string): Promise<PendingWrite[]> {
  if (!scope || typeof indexedDB === "undefined") return [];
  const rows = await transaction((store) => store.index("scope").getAll(scope) as IDBRequest<Stored[]>);
  // Receipts expire after one day. Old drafts remain exportable, never replay them blindly.
  return rows
    .sort((a, b) => a.created - b.created)
    .map(({ body, packed, key, created, failure }) => ({ body, packed, key, created, failure }));
}

export async function adoptWrites(from: string, to: string) {
  if (!from || !to || from === to || typeof indexedDB === "undefined") return;
  const rows = await localWrites(from);
  await transaction((store) => {
    for (const write of rows) {
      // Read again inside this transaction. A different tab may already have settled it.
      const id = from + ":" + write.body.operationId;
      const request = store.get(id);
      request.onsuccess = () => {
        if (!request.result) return;
        store.put({ ...request.result, id: to + ":" + write.body.operationId, scope: to });
        store.delete(id);
      };
    }
    return store.count();
  });
}

export async function rememberWrite(scope: string, write: PendingWrite, replaces?: string) {
  if (scope && typeof indexedDB !== "undefined") {
    const row: Stored = { ...write, scope, id: scope + ":" + write.body.operationId };
    // Replace the editor checkpoint and queue the confirmed edit in one transaction.
    await transaction((store) => {
      if (replaces) store.delete(scope + ":" + replaces);
      return store.put(row);
    });
  }
}
export async function forgetWrite(scope: string, write: PendingWrite) {
  if (scope && typeof indexedDB !== "undefined")
    await transaction((store) => store.delete(scope + ":" + write.body.operationId));
}

export async function sendWrite(room: string, write: PendingWrite, signal: AbortSignal, offline: () => void) {
  const { body, packed } = write;
  const { operationId, generation } = body;
  const expected = "expected" in body ? body.expected : undefined;
  const headers: Record<string, string> = packed
    ? {
        "Content-Type": STROKE_MIME,
        "X-Board-Command": JSON.stringify({ operationId, expected, generation }),
      }
    : { "Content-Type": "application/json" };
  let data: ArrayBuffer | string;
  if (packed) data = packed;
  else if (
    body.op === "batch" &&
    Array.isArray(body.upserts) &&
    ((body.upserts.some((i) => i.kind === "stroke") &&
      body.upserts.reduce((sum, i) => sum + (i.points?.length || 0), 0) > 12000) ||
      new TextEncoder().encode(JSON.stringify(body)).length > 900000)
  ) {
    headers["Content-Type"] = BOARD_WIRE;
    data = encodePacket(body, "upserts", body.upserts);
    if (data.byteLength > MAX_BATCH_BYTES)
      return { ok: false, error: "Группа слишком велика. Черновик доступен для выгрузки." };
  } else data = JSON.stringify(body);
  const bytes = !syncMetricsEnabled
    ? undefined
    : typeof data === "string"
      ? new TextEncoder().encode(data).byteLength
      : data.byteLength;
  let attempt = 0;
  while (!signal.aborted && withinReplayWindow(write)) {
    measureSync(attempt ? "retry" : "send", operationId, { bytes, attempt });
    let retryAfter = 0;
    try {
      const response = await fetch(`/api/board/${room}${packed ? "/stroke" : ""}`, {
        method: "POST",
        headers,
        body: data,
        signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
      });
      if (response.ok) {
        const receipt = (await response.json()) as { ok?: boolean; revision?: number };
        if (
          receipt.ok !== true ||
          typeof receipt.revision !== "number" ||
          !Number.isSafeInteger(receipt.revision) ||
          receipt.revision < 0
        )
          throw Error("Не получено подтверждение записи");
        return { ok: true, revision: receipt.revision };
      }
      if (response.status === 401) return { ok: false, expired: true };
      if (response.status < 500 && ![408, 429].includes(response.status)) {
        const failure = (await response.json().catch(() => null)) as { error?: string } | null;
        return {
          ok: false,
          conflict: response.status === 409,
          error: failure?.error || "Изменение не сохранено",
        };
      }
      retryAfter = Number(response.headers.get("Retry-After")) * 1000 || 0;
    } catch {
      /* Unknown outcome. Retry the same operation, never a new ID. */
    }
    if (signal.aborted) return { ok: false, stopped: true };
    offline();
    const wait = Math.max(
      retryAfter,
      Math.min(8000, 250 * 2 ** Math.min(attempt++, 5)) + Math.random() * 150,
    );
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", done);
        resolve();
      };
      const timer = setTimeout(done, Math.min(60000, wait));
      signal.addEventListener("abort", done, { once: true });
    });
  }
  return signal.aborted
    ? { ok: false, stopped: true }
    : { ok: false, error: "Срок отправки истёк. Изменение не сохранено." };
}
