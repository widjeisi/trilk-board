import { useEffect, useRef, useState, type RefObject } from "react";
import { measureSync } from "@/lib/sync-metrics";
import { geometryDependencies } from "@/lib/geometry";
import type { BoardItem } from "@/lib/board";
import type { Command } from "@/lib/board-command";
import type { RealtimeInk } from "@/lib/realtime";
import { MutationQueue } from "@/lib/mutation-queue";
import { prepareWrite, forgetWrite, rememberWrite, sendWrite, type PendingWrite } from "@/lib/board-outbox";
import type { SyncReply } from "@/lib/room-session";
import { EditorDraft, recoverDrafts, downloadWrites } from "@/lib/board-drafts";
import { useLatest } from "./use-latest";

type Options = {
  roomId: string;
  ready: boolean;
  generation: RefObject<number | null>;
  bridge: RefObject<RealtimeInk | null>;
  syncNow: RefObject<() => void>;
  invalidate: () => void;
  notify: (message: string) => void;
  peerCount: () => number;
  setConnected: (connected: boolean) => void;
};
export function useBoardWrites({
  roomId,
  ready,
  generation,
  bridge,
  syncNow,
  invalidate,
  notify,
  peerCount,
  setConnected,
}: Options) {
  const [pendingCount, setPendingCount] = useState(0);
  const [unsent, setUnsent] = useState<PendingWrite[]>([]);
  const [saveError, setSaveError] = useState("");
  const [queue] = useState(() => new MutationQueue(4));
  const pending = useRef(new Map<string, number>()),
    serial = useRef(0),
    edits = useRef(new Map<string, number>());
  const draftScope = useRef(""),
    writeClock = useRef(0),
    writer = useRef(new AbortController());
  const [editor] = useState(() => new EditorDraft(setSaveError));
  const savingDrafts = useRef(new Map<string, Promise<void>>());

  function trackDraft(item: BoardItem | null) {
    editor.track(draftScope.current, generation.current, item);
  }
  async function restoreDrafts(d: SyncReply, signal: AbortSignal) {
    draftScope.current = d.draftScope ? roomId + ":" + d.draftScope : "";
    const saved = await recoverDrafts(roomId, draftScope.current, d, signal).catch(() => {
      setSaveError("Локальное восстановление недоступно");
      return { pending: [], blocked: [] };
    });
    if (signal.aborted) return;
    if (saved.blocked.length) {
      setUnsent(saved.blocked);
      setSaveError("Есть черновики, которые требуют проверки. Их можно скачать.");
    }
    for (const write of saved.pending) submitWrite(write, true);
    if (saved.pending.length) notify("Восстанавливаем несохранённые изменения");
  }
  async function keepDraft(write: PendingWrite, scope: string) {
    const id = write.body.operationId;
    setUnsent((previous) => [...previous.filter((w) => w.body.operationId !== id), write]);
    setSaveError(write.failure || "Изменение не сохранено");
    const saved = rememberWrite(scope, write).catch(() => setSaveError("Не удалось записать черновик"));
    savingDrafts.current.set(id, saved);
    await saved;
    savingDrafts.current.delete(id);
  }
  // Interrupted input is for the author only. It must never replay on another generation.
  function interruptEditor(reason: string) {
    const draft = editor.take();
    if (draft) void keepDraft({ ...draft.write, failure: reason }, draft.scope);
  }
  const onExpired = useLatest(() => interruptEditor("Сеанс завершён. Текст сохранён в черновиках."));
  useEffect(() => {
    const expire = () => onExpired.current();
    window.addEventListener("board-auth-required", expire);
    const hide = () => {
      if (document.hidden) editor.flush();
    };
    window.addEventListener("pagehide", editor.flush);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("board-auth-required", expire);
      window.removeEventListener("pagehide", editor.flush);
      document.removeEventListener("visibilitychange", hide);
      editor.flush();
    };
  }, [onExpired, editor]);
  async function discardDraft(write: PendingWrite) {
    const id = write.body.operationId;
    const scope = draftScope.current;
    try {
      await savingDrafts.current.get(id);
      await forgetWrite(scope, write);
      setUnsent((previous) => previous.filter((w) => w.body.operationId !== id));
      setSaveError("");
      return true;
    } catch {
      setSaveError("Не удалось очистить локальный черновик");
      return false;
    }
  }
  function enqueue(body: Command, key?: string, packed?: ArrayBuffer, settled?: (ok: boolean) => void) {
    if (!roomId || !ready || generation.current === null) {
      notify("Подождите подключения к доске");
      return;
    }
    const write = prepareWrite(body, generation.current, writeClock.current, key, packed);
    writeClock.current = write.created;
    const checkpoint =
      body.op === "put" && body.item && (body.item.kind === "text" || body.item.kind === "note")
        ? editor.take(body.item.id)
        : undefined;
    submitWrite(write, false, settled, checkpoint?.write.body.operationId);
  }
  function submitWrite(
    write: PendingWrite,
    replay: boolean,
    settled?: (ok: boolean) => void,
    replaces?: string,
  ) {
    const { key, body } = write,
      scope = draftScope.current,
      signal = writer.current.signal;
    if (key) {
      pending.current.set(key, (pending.current.get(key) || 0) + 1);
      edits.current.set(key, ++serial.current);
    }
    setPendingCount((n) => n + 1);
    measureSync("queued", body.operationId, {
      dropped: bridge.current?.skippedTransfers,
      peers: peerCount(),
    });
    const saved = replay
      ? Promise.resolve()
      : rememberWrite(scope, write, replaces).catch(() =>
          setSaveError("Не удалось сохранить черновик на устройстве"),
        );
    void queue.submit(
      key || "metadata",
      async () => {
        await saved;
        const result = await sendWrite(roomId, write, signal, () => setConnected(false));
        if (result.stopped || signal.aborted) return;
        measureSync(result.ok ? "accepted" : "rejected", body.operationId, { revision: result.revision });
        if (result.expired) {
          writer.current.abort();
          window.dispatchEvent(new Event("board-auth-required"));
          return;
        }
        if (!result.ok) {
          const failed = { ...write, failure: result.error || "Изменение не сохранено" };
          await keepDraft(failed, scope);
          if (key) bridge.current?.cancel(key);
          invalidate();
        } else {
          setConnected(true);
          bridge.current?.saved(result.revision);
          if (body.op === "clear") invalidate();
        }
        settled?.(result.ok);
        if (key) {
          const count = (pending.current.get(key) || 1) - 1;
          if (count) pending.current.set(key, count);
          else pending.current.delete(key);
        }
        setPendingCount((n) => Math.max(0, n - 1));
        syncNow.current();
        if (result.ok)
          await forgetWrite(scope, write).catch(() => setSaveError("Не удалось очистить локальный черновик"));
      },
      key === "*" ||
        body.op === "settings" ||
        replay ||
        (body.op === "put" && geometryDependencies(body.item?.geometry).length > 0),
    );
  }

  return {
    pendingCount,
    unsent,
    saveError,
    enqueue,
    pending,
    edits,
    serial,
    writer,
    restoreDrafts,
    interruptEditor,
    trackDraft,
    discardDraft,
    exportDrafts: () => downloadWrites(roomId, unsent),
    dismissSaveError: () => setSaveError(""),
  };
}
