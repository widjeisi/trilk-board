import { currentLanguage } from "./language.ts";
import type { BoardItem } from "./board";
import {
  adoptWrites,
  forgetWrite,
  rememberWrite,
  localWrites,
  withinReplayWindow,
  type PendingWrite,
} from "./board-outbox.ts";
import { decodeStroke } from "./stroke-codec.ts";
import type { SyncReply } from "./room-session.ts";

const key = (id: string) => "trilk-recovery:" + id;

export function readTicket(id: string) {
  try {
    return sessionStorage.getItem(key(id)) ?? undefined;
  } catch {
    return undefined;
  }
}
export function clearTickets() {
  try {
    for (const name of Object.keys(sessionStorage))
      if (name.startsWith("trilk-recovery:")) sessionStorage.removeItem(name);
  } catch {
    /* private browsing */
  }
}

// Each editor gets its own operation ID, even if two tabs edit the same object.
// Checkpoints are always blocked from automatic replay.
export class EditorDraft {
  private active?: { scope: string; write: PendingWrite };
  private timer?: ReturnType<typeof setTimeout>;

  private readonly report: (message: string) => void;

  constructor(report: (message: string) => void) {
    this.report = report;
  }

  track(scope: string, generation: number | null, item: BoardItem | null) {
    if (!item?.text?.trim() || generation === null) {
      const discarded = this.take();
      if (discarded)
        void forgetWrite(discarded.scope, discarded.write).catch(() =>
          this.report("Не удалось очистить локальный черновик"),
        );
      return;
    }
    const operationId = this.active?.write.body.operationId ?? crypto.randomUUID();
    this.active = {
      scope,
      write: {
        body: { op: "put", operationId, generation, item },
        created: Date.now(),
        failure: "Редактирование прервано. Текст сохранён на устройстве.",
      },
    };
    // Rate-limit writes without delaying the first checkpoint on continuous input.
    this.timer ??= setTimeout(this.flush, 250);
  }

  flush = () => {
    if (this.timer === undefined) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.active) return;
    const { scope, write } = this.active;
    void rememberWrite(scope, write).catch(() => this.report("Не удалось записать черновик"));
  };

  take(itemId?: string) {
    const saved = this.active;
    if (itemId && (saved?.write.body.op !== "put" || saved.write.body.item?.id !== itemId)) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.active = undefined;
    return saved;
  }
}

const damagedStroke = "Не удалось прочитать сохранённый штрих";

export function exportDraft({ body, packed, created, failure }: PendingWrite) {
  if (!packed) return { created, failure, command: body };
  try {
    return { created, failure, command: { ...body, item: decodeStroke(packed) } };
  } catch {
    // Preserve the original bytes and continue exporting the other drafts.
    return {
      created,
      failure: failure || damagedStroke,
      command: body,
      packedBytes: Array.from(new Uint8Array(packed)),
    };
  }
}

export function downloadWrites(roomId: string, writes: PendingWrite[]) {
  if (!writes.length) return;
  const operations = writes.map(exportDraft);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify({ roomId, operations })], { type: "application/json" }),
  );
  a.download = "trilk-drafts-" + roomId + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

export async function recoverDrafts(roomId: string, scope: string, reply: SyncReply, signal: AbortSignal) {
  let keepTicket = false;
  if (reply.previous && reply.previous !== reply.draftScope) {
    const from = roomId + ":" + reply.previous;
    const old = await localWrites(from);
    if (old.length && !signal.aborted) {
      if (
        confirm(
          currentLanguage() === "en"
            ? `This tab has unsent changes (${old.length}). Restore them on the same board?`
            : `В этой вкладке остались неотправленные изменения (${old.length}). Восстановить их на той же доске?`,
        )
      ) {
        await adoptWrites(from, scope);
      } else {
        keepTicket = true;
        if (
          confirm(
            currentLanguage() === "en"
              ? "Download the remaining drafts as JSON?"
              : "Скачать копию оставшихся черновиков в JSON?",
          )
        )
          downloadWrites(roomId, old);
      }
    }
  }
  if (!keepTicket && reply.ticket && !signal.aborted) {
    try {
      sessionStorage.setItem(key(roomId), reply.ticket);
    } catch {
      /* no cross-login recovery */
    }
  }
  const pending: PendingWrite[] = [],
    blocked: PendingWrite[] = [];
  for (const w of await localWrites(scope)) {
    const unguarded = (w.body.op === "settings" || w.body.op === "title") && w.body.previous === undefined;
    if (unguarded || w.failure || !withinReplayWindow(w) || w.body.generation !== reply.room.generation) {
      blocked.push(w);
      continue;
    }
    if (w.packed) {
      try {
        decodeStroke(w.packed);
      } catch {
        blocked.push({ ...w, failure: damagedStroke });
        continue;
      }
    }
    pending.push(w);
  }
  return { pending, blocked };
}
