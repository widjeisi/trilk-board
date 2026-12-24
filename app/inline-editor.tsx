"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  Italic,
  Minus,
  Plus,
  Underline,
  X,
} from "lucide-react";
import { COLORS, type BoardItem } from "@/lib/board";
import { displayColor, noteColor, noteColors } from "@/lib/appearance";
import { boardFont, textStyle } from "@/lib/board-text";
import { createTextEditor } from "./rich-text";
import { flagsOf, marks } from "@/lib/text-runs";
import { letterKey } from "@/lib/shortcuts";
import { resizeTextBox, textLayout } from "@/lib/note-layout";
import { canPrintMath, normalizeMath } from "@/lib/math-expression";
import { canPrint, normalizePrinted } from "@/lib/printed-text";
import { TEXT_LIMIT } from "@/lib/text-limits";
import { useLanguage } from "./language";
import type { BoardController } from "./use-board";

const formats = [
  ["bold", Bold, "Полужирный", "b"],
  ["italic", Italic, "Курсив", "i"],
  ["underline", Underline, "Подчёркивание", "u"],
] as const;
const alignments = [
  ["left", AlignLeft, "По левому краю"],
  ["center", AlignCenter, "По центру"],
  ["right", AlignRight, "По правому краю"],
] as const;

function editableBox(item: BoardItem): BoardItem {
  if (item.printed || item.align) return item;
  const w = item.kind === "note" ? (item.w ?? 215) : Math.max(80, Math.ceil(textLayout(item).width) + 2);
  return { ...item, w: Math.min(10000, w), align: "left" };
}

type Edge = "left" | "right" | "bottom";
const handles = [
  ["left", "Изменить ширину слева"],
  ["right", "Изменить ширину справа"],
  ["bottom", "Изменить высоту стикера"],
] as const;

function resize(item: BoardItem, edge: Edge, delta: number) {
  if (edge === "bottom") return { ...item, h: Math.max(72, Math.min(10000, (item.h ?? 192) + delta)) };
  return resizeTextBox(item, edge === "left", delta);
}

type Props = { board: BoardController; edit: NonNullable<BoardController["edit"]> };

export function InlineEditor({ board: b, edit: { item, isNew } }: Props) {
  const { t, language } = useLanguage();
  const [initial] = useState(() => editableBox(item));
  const [draft, setDraft] = useState(initial);
  const [palette, setPalette] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLElement | null>(null);
  const editor = useRef<ReturnType<typeof createTextEditor> | null>(null);
  const [active, setActive] = useState(() => initial.runs?.[0][1] ?? flagsOf(initial));
  const resizing = useRef<{ edge: Edge; start: number; before: BoardItem; pointer: number } | null>(null);
  const note = item.kind === "note";
  const color = note ? noteColor : displayColor;
  const colorLabel = t(note ? "Цвет стикера" : "Цвет текста");
  const value = draft.text ?? "";
  const limit = item.math ? 600 : item.printed ? 200 : TEXT_LIMIT;
  const length = Array.from(value).length;
  const invalid = length > limit;
  const { z } = b.view;
  const left = draft.x * z + b.view.x,
    top = draft.y * z + b.view.y;
  const width = item.printed ? Math.max(200, draft.w ?? 0) : draft.w!;
  const font = item.printed ? 18 : draft.size;
  const style = textStyle(font, draft.bold, draft.italic);
  const maxHeight = Math.max(60, b.dimensions.h - 112 - 78) / z;
  const minHeight = Math.min(maxHeight, note ? (draft.h ?? 192) : style.lineHeight + 2);

  // Reveal the growing writing area without changing its document coordinates.
  const reveal = useEffectEvent((height: number) => {
    const margin = b.dimensions.w <= 600 ? 64 : 92;
    const rightLimit = b.dimensions.w - width * z - 18;
    const x = Math.max(rightLimit >= margin ? margin : 18, Math.min(left, rightLimit));
    const y = Math.max(112, Math.min(top, b.dimensions.h - height * z - 78));
    const dx = resizing.current ? 0 : x - left;
    if (Math.abs(dx) > 0.5 || Math.abs(y - top) > 0.5) b.panForText(dx, y - top);
  });
  useLayoutEffect(() => {
    const el = input.current!;
    if (initial.printed) {
      el.focus({ preventScroll: true });
      return;
    }
    editor.current = createTextEditor(
      el,
      initial,
      (patch) => {
        setDraft((previous) => ({ ...previous, ...patch }));
      },
      setActive,
    );
    return () => {
      editor.current?.destroy();
      editor.current = null;
    };
  }, [initial]);
  useLayoutEffect(() => {
    const el = input.current!;
    const scroll = el.scrollTop;
    el.style.height = "auto";
    el.style.height = Math.ceil(el.scrollHeight) + "px";
    el.scrollTop = scroll;
    reveal(el.offsetHeight);
  }, [value, width, font, draft.bold, draft.italic, draft.runs, minHeight, maxHeight, z, b.dimensions.w]);

  // Keep old unwrapped text and welcome-note typography on a no-op edit.
  const changed =
    value !== initial.text ||
    draft.x !== initial.x ||
    draft.w !== initial.w ||
    draft.h !== initial.h ||
    draft.align !== initial.align ||
    draft.size !== initial.size ||
    draft.color !== initial.color ||
    flagsOf(draft) !== flagsOf(initial) ||
    JSON.stringify(draft.runs) !== JSON.stringify(initial.runs);
  const trackDraft = useEffectEvent((item: BoardItem | null) => b.trackDraft(item));
  useLayoutEffect(() => {
    trackDraft(changed || isNew ? draft : null);
  }, [changed, draft, isNew]);

  function close() {
    b.trackDraft(null);
    b.setEdit(null);
    b.setSelected(isNew ? null : item.id);
    b.setTool("select");
  }

  function finish() {
    if (!value.trim()) {
      close();
      return true;
    }
    if (invalid) return false;
    const text = item.math ? normalizeMath(value) : item.printed ? normalizePrinted(value) : value;
    if (item.printed && !(item.math ? canPrintMath(text) : canPrint(text))) {
      b.notify(
        item.math
          ? t("Проверьте формулу: например x^{2}, x_{1}, \\frac{1}{2}, \\sqrt{9}")
          : t("Используйте русские или английские буквы, числа и знаки"),
      );
      return false;
    }
    if ((isNew || changed) && !b.save({ ...draft, text }, isNew ? null : item)) return false;
    b.setSelected(item.id);
    b.setTool("select");
    b.setEdit(null);
    return true;
  }

  const outside = useEffectEvent((event: PointerEvent) => {
    if (root.current?.contains(event.target as Node) || resizing.current) return;
    const canvas = event.target instanceof Element && event.target.closest(".board-surface");
    const saved = finish();
    // A click that ends typing must not also start a new board gesture.
    if (canvas || !saved) {
      event.preventDefault();
      event.stopPropagation();
    }
    if (!saved) input.current?.focus();
  });
  useEffect(() => {
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, []);

  function startResize(e: React.PointerEvent<HTMLButtonElement>) {
    if (e.button !== 0 || resizing.current) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const edge = e.currentTarget.dataset.edge as Edge;
    const start = edge === "bottom" ? e.clientY : e.clientX;
    const before = edge === "bottom" ? { ...draft, h: input.current!.offsetHeight } : draft;
    resizing.current = { edge, start, before, pointer: e.pointerId };
  }
  function dragResize(e: React.PointerEvent<HTMLButtonElement>) {
    const drag = resizing.current;
    if (drag?.pointer === e.pointerId) {
      const current = drag.edge === "bottom" ? e.clientY : e.clientX;
      setDraft(resize(drag.before, drag.edge, (current - drag.start) / z));
    }
  }
  function cancelResize(e: React.PointerEvent<HTMLButtonElement>) {
    if (resizing.current?.pointer === e.pointerId) setDraft(resizing.current.before);
  }
  function endResize(e: React.PointerEvent<HTMLButtonElement>) {
    if (resizing.current?.pointer === e.pointerId) resizing.current = null;
  }

  function change(patch: Partial<BoardItem>) {
    setDraft((previous) => ({ ...previous, ...patch }));
    input.current?.focus({ preventScroll: true });
  }
  function toggle(key: (typeof formats)[number][0]) {
    editor.current?.toggle(key);
  }
  const inputProps = {
    ref: (el: HTMLElement | null) => {
      input.current = el;
    },
    "aria-label": item.math ? t("Формула в LaTeX") : t("Текст"),
    "aria-invalid": invalid,
    "aria-describedby": invalid ? "editor-limit" : undefined,
    className: note ? "inline-input inline-note" : "inline-input",
    onPointerDown: () => setPalette(false),
    style: {
      minHeight,
      maxHeight,
      fontFamily: boardFont,
      fontSize: font,
      lineHeight: note ? 1.45 : style.lineHeight + "px",
      letterSpacing: note ? "-0.2px" : style.letterSpacing,
      textAlign: draft.align,
      color: note ? "var(--ink)" : color(draft.color, b.appearanceSurface),
      background: note ? color(draft.color, b.appearanceSurface) : "var(--canvas)",
    },
  };
  const toolbarWidth = Math.min(b.dimensions.w - 16, item.printed ? 256 : 394);
  return (
    <div
      ref={root}
      className="inline-editor"
      onKeyDownCapture={(e) => {
        if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
        if (!item.printed && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
          const format = formats.find(([, , , shortcut]) => shortcut === letterKey(e));
          if (format) {
            e.preventDefault();
            if (!e.repeat) toggle(format[0]);
            return;
          }
        }
        if (e.key === "Escape") {
          e.preventDefault();
          if (palette) setPalette(false);
          else close();
        } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          e.stopPropagation();
          finish();
        }
      }}
    >
      <div className="inline-box" style={{ left, top, width, transform: "scale(" + z + ")" }}>
        {item.printed ? (
          <textarea
            {...inputProps}
            rows={1}
            value={value}
            placeholder={item.math ? "x^{2} + \\frac{1}{2}" : t("Введите текст")}
            onChange={(e) => setDraft({ ...draft, text: e.currentTarget.value })}
          />
        ) : (
          <div
            {...inputProps}
            role="textbox"
            aria-multiline="true"
            data-placeholder={value ? undefined : t("Введите текст")}
          />
        )}
        {!item.printed &&
          handles.map(([edge, label]) => {
            if (edge === "bottom" && !note) return null;
            const shift =
              edge === "bottom"
                ? "translateY(7px)"
                : edge === "left"
                  ? "translateX(-7px)"
                  : "translateX(7px)";
            const keys = edge === "bottom" ? ["ArrowUp", "ArrowDown"] : ["ArrowLeft", "ArrowRight"];
            return (
              <button
                key={edge}
                className={"text-grip " + edge}
                data-edge={edge}
                style={{ transform: "scale(" + 1 / z + ") " + shift }}
                aria-label={t(label)}
                onPointerDown={startResize}
                onPointerMove={dragResize}
                onPointerCancel={cancelResize}
                onLostPointerCapture={endResize}
                onKeyDown={(e) => {
                  if (!keys.includes(e.key)) return;
                  e.preventDefault();
                  setDraft(resize(draft, edge, e.key === keys[0] ? -10 : 10));
                }}
              />
            );
          })}
      </div>
      <div
        className={"inline-tools floating-panel" + (top < 185 ? " below" : "")}
        role="group"
        aria-label={t("Редактировать текст")}
        style={{
          left: Math.max(8, Math.min(left, b.dimensions.w - toolbarWidth - 8)),
          top: Math.max(4, top - 50),
          width: toolbarWidth,
        }}
        onMouseDown={(e) => e.preventDefault()}
      >
        {!item.printed && (
          <>
            <button
              title={t("Уменьшить шрифт")}
              aria-label={t("Уменьшить шрифт")}
              disabled={font <= 10}
              onClick={() => change({ size: Math.max(10, font - 2) })}
            >
              <Minus size={15} />
            </button>
            <span className="inline-size">{font}</span>
            <button
              title={t("Увеличить шрифт")}
              aria-label={t("Увеличить шрифт")}
              disabled={font >= 100}
              onClick={() => change({ size: Math.min(100, font + 2) })}
            >
              <Plus size={15} />
            </button>
            {formats.map(([key, Icon, label, shortcut]) => (
              <button
                key={key}
                title={t(label)}
                aria-label={t(label)}
                aria-pressed={!!(active & marks[key])}
                aria-keyshortcuts={`Control+${shortcut} Meta+${shortcut}`}
                onClick={() => toggle(key)}
              >
                <Icon size={16} />
              </button>
            ))}
            <i />
            {alignments.map(([align, Icon, label]) => (
              <button
                key={align}
                title={t(label)}
                aria-label={t(label)}
                aria-pressed={draft.align === align}
                onClick={() => change({ align })}
              >
                <Icon size={16} />
              </button>
            ))}
          </>
        )}
        {item.printed && (
          <span className="inline-kind">{t(item.math ? "Математическая запись" : "Распознанный текст")}</span>
        )}
        <button
          title={colorLabel}
          aria-label={colorLabel}
          aria-expanded={palette}
          onClick={() => setPalette(!palette)}
        >
          <span className="inline-color" style={{ background: color(draft.color, b.appearanceSurface) }} />
        </button>
        <i />
        <button aria-label={t("Отменить правку")} title={t("Отменить правку") + " (Esc)"} onClick={close}>
          <X size={16} />
        </button>
        <button
          className="inline-done"
          aria-label={t("Готово")}
          title={t("Готово")}
          disabled={invalid || !value.trim()}
          onClick={finish}
        >
          <Check size={17} />
        </button>
        {palette && (
          <div className="inline-palette floating-panel">
            {(note ? noteColors : COLORS).map((c) => (
              <button
                key={c}
                aria-label={colorLabel + " " + c}
                aria-pressed={draft.color === c}
                onClick={() => {
                  change({ color: c });
                  setPalette(false);
                }}
              >
                <span className="inline-color" style={{ background: color(c, b.appearanceSurface) }} />
              </button>
            ))}
          </div>
        )}
        {invalid && (
          <span id="editor-limit" className="inline-limit floating-panel" role="alert">
            {language === "en"
              ? `Use at most ${limit} characters. You entered ${length}.`
              : `Сократите текст до ${limit} символов. Сейчас ${length}.`}
          </span>
        )}
        {item.printed && !palette && !!item.alternatives?.length && (
          <div className="inline-alternatives floating-panel">
            {item.alternatives.map((text) => (
              <button key={text} aria-pressed={value === text} onClick={() => change({ text })}>
                {text}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
