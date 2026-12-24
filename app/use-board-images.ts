import { useEffect, useRef, useState, type RefObject } from "react";
import { prepareImage } from "@/lib/image-client";
import { MutationQueue } from "@/lib/mutation-queue";
import { BLUE, type BoardItem } from "@/lib/board";
import { currentLanguage } from "@/lib/language";
import type { XY } from "@/lib/geometry";
import type { View } from "./use-board-camera";
import { useLatest } from "./use-latest";

const uid = () => crypto.randomUUID();
type Options = {
  current: RefObject<{ roomId: string; view: View }>;
  ready: boolean;
  notify: (message: string) => void;
  onInserted: (item: BoardItem) => void;
  world: (event: React.DragEvent<HTMLDivElement>) => [number, number, number];
};
export function useBoardImages({ current, ready, notify, onInserted, world }: Options) {
  const [uploadCount, setUploadCount] = useState(0);
  const [uploadQueue] = useState(() => new MutationQueue(2));
  const imageEpoch = useRef(0);
  useEffect(
    () => () => {
      imageEpoch.current++;
    },
    [],
  );
  async function insertImages(files: File[], at?: XY) {
    const state = current.current;
    if (!state.roomId || !ready) {
      notify("Подождите подключения к доске");
      return;
    }
    if (files.length > 20) {
      notify("Выберите не больше 20 изображений за один раз.");
      return;
    }
    const epoch = imageEpoch.current;
    if (!files.length) return;
    const center: XY = at || [
        (innerWidth / 2 - state.view.x) / state.view.z,
        (innerHeight / 2 - state.view.y) / state.view.z,
      ],
      room = state.roomId,
      zoom = state.view.z;
    const failures: string[] = [];
    await Promise.all(
      files.map((file, index) => {
        setUploadCount((n) => n + 1);
        return uploadQueue.submit(uid(), async () => {
          try {
            if (imageEpoch.current !== epoch) return;
            const blob = await prepareImage(file),
              response = await fetch(`/api/board/${room}/assets`, {
                method: "POST",
                headers: { "Content-Type": blob.type },
                body: blob,
                signal: AbortSignal.timeout(60000),
              }),
              data = (await response.json()) as { id: string; width: number; height: number; error?: string };
            if (!response.ok) throw Error(data.error || "Не удалось загрузить изображение");
            if (imageEpoch.current !== epoch || current.current.roomId !== room) return;
            const scale = Math.min(1, 640 / zoom / data.width, (innerHeight * 0.65) / zoom / data.height),
              // A very thin image still needs one board unit on each axis to be saved.
              w = Math.max(1, data.width * scale),
              h = Math.max(1, data.height * scale);
            const item: BoardItem = {
              id: uid(),
              kind: "image",
              assetId: data.id,
              x: center[0] - w / 2 + (index * 24) / zoom,
              y: center[1] - h / 2 + (index * 24) / zoom,
              w,
              h,
              color: BLUE,
              size: 1,
              text: file.name || (currentLanguage() === "en" ? "Screenshot" : "Скриншот"),
            };
            onInserted(item);
          } catch (error) {
            if (epoch !== imageEpoch.current) return;
            failures.push(file.name);
            notify(
              error instanceof Error && error.name !== "TypeError"
                ? error.message
                : "Не удалось вставить изображение. Попробуйте снова.",
            );
          } finally {
            setUploadCount((n) => Math.max(0, n - 1));
          }
        });
      }),
    );
    if (files.length > 1 && failures.length && epoch === imageEpoch.current) {
      const count = files.length - failures.length + " / " + files.length;
      const names = failures.slice(0, 3).join(", ") + (failures.length > 3 ? "…" : "");
      notify(
        currentLanguage() === "en"
          ? "Uploaded " + count + ". Failed to upload " + names
          : "Загружено " + count + ". Не удалось загрузить " + names,
      );
    }
  }
  const imageActions = useLatest({ insertImages });
  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('input,textarea,[contenteditable="true"],[role="dialog"]')) return;
      const files = Array.from(event.clipboardData?.items || [])
        .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
        .map((item) => item.getAsFile())
        .filter((file): file is File => !!file);
      if (files.length) {
        event.preventDefault();
        void imageActions.current.insertImages(files);
      }
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  }, [imageActions]);
  function dropImages(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    const files = Array.from(event.dataTransfer.files);
    if (files.length) {
      const p = world(event);
      void insertImages(files, [p[0], p[1]]);
    }
  }

  return {
    uploadCount,
    insertImages,
    dropImages,
    cancelImages: () => {
      imageEpoch.current++;
    },
  };
}
