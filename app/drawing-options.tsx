import { useLanguage } from "./language";
import { Check, ChevronLeft, Feather, Highlighter, PenTool } from "lucide-react";
import { COLORS } from "@/lib/board";
import { displayColor, type Surface } from "@/lib/appearance";
import type { BoardController } from "./use-board";

type Options = {
  presets: BoardController["pen"];
  surface: Surface;
  close: () => void;
};

type Controls = Pick<Options, "presets" | "surface"> & {
  tool: "pen" | "marker";
};

function BrushControls({ presets, surface, tool }: Controls) {
  const { t } = useLanguage();
  const marker = tool === "marker";
  const { color, size } = presets.selected;
  return (
    <>
      <div className="pen-presets">
        {presets.presets.map((preset, index) => (
          <button
            key={index}
            className={presets.index === index ? "chosen" : ""}
            aria-pressed={presets.index === index}
            aria-label={`${t(marker ? "Набор маркера" : "Набор пера")} ${index + 1}`}
            onClick={() => presets.choose(index)}
          >
            <span style={{
              background: displayColor(preset.color, surface),
              height: marker ? preset.size / 2 : preset.size,
            }} />
          </button>
        ))}
      </div>
      <div className="color-options">
        {COLORS.map(value => (
          <button
            key={value}
            className={"color-swatch " + (color === value ? "chosen" : "")}
            style={{ "--swatch": displayColor(value, surface) } as React.CSSProperties}
            onClick={() => presets.update({ color: value })}
            aria-label={`${t("Цвет")} ${value}`}
            aria-pressed={color === value}
          >
            {color === value && <Check size={14} />}
          </button>
        ))}
      </div>
      <div className="stroke-options">
        {(marker ? [8, 16, 24, 32] : [2, 3, 6, 10]).map(value => (
          <button
            key={value}
            className={size === value ? "chosen" : ""}
            aria-label={`${t("Толщина")} ${value}`}
            aria-pressed={size === value}
            onClick={() => presets.update({ size: value })}
          >
            <i style={{ height: marker ? value / 2 : value, width: marker ? 15 : value }} />
          </button>
        ))}
        <span>{size} px</span>
      </div>
    </>
  );
}

export function PenOptions({ presets, surface, close, calligraphy, toggleCalligraphy }:
  Options & Pick<BoardController, "calligraphy" | "toggleCalligraphy">) {
  const { t } = useLanguage();
  return (
    <aside className="pen-options floating-panel drawing-options" aria-label={t("Параметры пера")}>
      <div className="pen-options-title">
        <PenTool size={17} />
        <span>{t("Перо")}</span>
        <span className="pencil-badge">P</span>
        <button className="icon-button small" onClick={close} aria-label={t("Свернуть параметры пера")}>
          <ChevronLeft size={15} />
        </button>
      </div>
      <button
        className={"calligraphy-toggle " + (calligraphy ? "enabled" : "")}
        role="switch"
        aria-checked={calligraphy}
        aria-label={t("Каллиграфия")}
        onClick={toggleCalligraphy}
      >
        <Feather size={18} />
        <span>
          <b>{t("Каллиграфия")}</b>
          <small>{t("Контрастные штрихи без нажима")}</small>
        </span>
        <i aria-hidden="true" />
      </button>
      <BrushControls tool="pen" presets={presets} surface={surface} />
    </aside>
  );
}

export function MarkerOptions({ presets, surface, close }: Options) {
  const { t } = useLanguage();
  return (
    <aside className="pen-options floating-panel drawing-options marker-options" aria-label={t("Параметры маркера")}>
      <div className="pen-options-title">
        <Highlighter size={17} />
        <span>{t("Маркер")}</span>
        <span className="pencil-badge">M</span>
        <button className="icon-button small" onClick={close} aria-label={t("Свернуть параметры маркера")}>
          <ChevronLeft size={15} />
        </button>
      </div>
      <BrushControls tool="marker" presets={presets} surface={surface} />
    </aside>
  );
}
