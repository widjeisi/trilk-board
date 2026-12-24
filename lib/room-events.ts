// Hints carry no user content. The database cursor remains authoritative across
// worker instances, reconnects and missed notifications.
const rooms = new Map<string, Set<() => void>>();
export function wakeReaders(room: string) {
  const readers = rooms.get(room);
  if (readers) for (const finish of readers) finish();
}

export async function waitForRevision(db: D1Database, room: string, cursor: number, signal: AbortSignal) {
  if (signal.aborted) return;
  const watchers = rooms.get(room) ?? new Set<() => void>();
  if (watchers.size >= 128) return;
  rooms.set(room, watchers);
  let release!: () => void;
  const changed = new Promise<void>((resolve) => {
    release = resolve;
  });
  watchers.add(release);
  // Register before the read. A writer in another isolate is observed by the
  // ordinary snapshot after the bounded wait. Never hold a DB transaction open.
  const timer = setTimeout(release, 180);
  signal.addEventListener("abort", release, { once: true });
  try {
    const state = await db
      .prepare("SELECT revision FROM rooms WHERE id=?")
      .bind(room)
      .first<{ revision: number }>();
    if (state?.revision === cursor) await changed;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", release);
    watchers.delete(release);
    if (!watchers.size) rooms.delete(room);
  }
}

export function roomHub(namespace: DurableObjectNamespace, room: string) {
  return namespace.get(namespace.idFromName(room));
}
