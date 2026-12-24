import type { BoardItem } from "./board";

export const surfaces = [
  {
    id: "light",
    name: "Светлая",
    canvas: "#f8f8f6",
    panel: "#ffffff",
    grid: "#d4d5d2",
    ink: "#222327",
    muted: "#64666a",
    dark: false,
  },
  {
    id: "paper",
    name: "Бумага",
    canvas: "#faf3e4",
    panel: "#fffcf5",
    grid: "#ded2bc",
    ink: "#392f27",
    muted: "#796958",
    dark: false,
  },
  {
    id: "sage",
    name: "Шалфей",
    canvas: "#e8f1eb",
    panel: "#f8fcf9",
    grid: "#c0d6ca",
    ink: "#1a3932",
    muted: "#56736b",
    dark: false,
  },
  {
    id: "dusk",
    name: "Сумерки",
    canvas: "#121b32",
    panel: "#1c2843",
    grid: "#2b3b5b",
    ink: "#ebefff",
    muted: "#adbad6",
    dark: true,
  },
  {
    id: "graphite",
    name: "Графит",
    canvas: "#202126",
    panel: "#2a2c32",
    grid: "#393c43",
    ink: "#f1f1f5",
    muted: "#b5b6c2",
    dark: true,
  },
  {
    id: "black",
    name: "Чёрная",
    canvas: "#000000",
    panel: "#151517",
    grid: "#202024",
    ink: "#f1f1f4",
    muted: "#afafb9",
    dark: true,
  },
];

export const accents = [
  { name: "Синий", value: "#2d50ff" },
  { name: "Фиолетовый", value: "#8248e6" },
  { name: "Розовый", value: "#dc347a" },
  { name: "Коралловый", value: "#ed5332" },
  { name: "Янтарный", value: "#e59813" },
  { name: "Зелёный", value: "#219657" },
  { name: "Бирюзовый", value: "#008b96" },
  { name: "Лазурный", value: "#0284c7" },
  { name: "Индиго", value: "#5040bd" },
  { name: "Сиреневый", value: "#b059c9" },
  { name: "Малиновый", value: "#be1849" },
  { name: "Медный", value: "#b85a21" },
  { name: "Оливковый", value: "#809a17" },
  { name: "Мятный", value: "#0daa82" },
  { name: "Стальной", value: "#586b88" },
];

export type Surface = (typeof surfaces)[number];
export type Appearance = { surface: string; accent: string };
export const defaultAppearance: Appearance = { surface: surfaces[0].id, accent: accents[0].value };
export const appearanceKey = "trilk-appearance-v1";
const hex = /^#[0-9a-f]{6}$/i;

export function parseAppearance(raw: string | null): Appearance | null {
  if (!raw) return null;
  try {
    const settings = JSON.parse(raw);
    if (
      surfaces.some((s) => s.id === settings?.surface) &&
      typeof settings.accent === "string" &&
      hex.test(settings.accent)
    )
      return { surface: settings.surface, accent: settings.accent.toLowerCase() };
  } catch {
    /* Ignore invalid preferences left in browser storage. */
  }
  return null;
}

function channels(color: string) {
  const value = parseInt(color.slice(1), 16);
  return [value >> 16, (value >> 8) & 255, value & 255];
}
function luminance(color: string) {
  const [r, g, b] = channels(color)
    .map((c) => c / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string) {
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

function mix(color: string, target: string, part: number) {
  const end = channels(target);
  return (
    "#" +
    channels(color)
      .map((c, i) =>
        Math.round(c + (end[i] - c) * part)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

function readable(color: string, background: string, dark: boolean, ratio: number) {
  if (contrast(color, background) >= ratio) return color;
  const target = dark ? "#ffffff" : "#000000";
  let lo = 0,
    hi = 1;
  for (let i = 0; i < 9; i++) {
    const mid = (hi + lo) / 2;
    if (contrast(mix(color, target, mid), background) >= ratio) hi = mid;
    else lo = mid;
  }
  return mix(color, target, hi);
}

export function paletteFor(settings: Appearance) {
  const surface = surfaces.find((s) => s.id === settings.surface) ?? surfaces[0];
  return {
    surface,
    accent: readable(settings.accent, surface.panel, surface.dark, 4.8),
    onAccent: surface.dark ? "#101115" : "#ffffff",
  };
}
export type Palette = ReturnType<typeof paletteFor>;
export const defaultPalette = paletteFor(defaultAppearance);

// Keep rendering separate from the shared document, undo stack and export.
const colors = new Map<string, string>();
export function displayColor(color: string, surface: Surface) {
  if (!surface.dark || !hex.test(color)) return color;
  if (color === "#15223e" || color === "#000000") return surface.ink;
  const key = surface.id + color;
  let result = colors.get(key);
  if (!result) {
    result = readable(color, surface.canvas, true, 5.5);
    if (colors.size >= 512) colors.clear();
    colors.set(key, result);
  }
  return result;
}

const darkNotes: Record<string, string> = {
  "#fff6d9": "#514326",
  "#ffe4b8": "#633e1c",
  "#fbe8e3": "#5b3531",
  "#ffd1de": "#622f46",
  "#eee7fa": "#483959",
  "#e9eeff": "#313e63",
  "#fff18c": "#62511a",
  "#ffc393": "#733b20",
  "#ffa8a3": "#762a30",
  "#f5abe2": "#692858",
  "#d3bbff": "#523377",
  "#a9cbff": "#204b7b",
  "#e0f5b1": "#435722",
  "#b2e9b9": "#255631",
  "#e6f1ed": "#254a43",
  "#a5ede4": "#13575b",
  "#c6edff": "#274a5a",
  "#e1e5ec": "#414957",
};
export const noteColors = Object.keys(darkNotes);
export function noteColor(color: string, surface: Surface) {
  if (!surface.dark || !hex.test(color)) return color;
  return darkNotes[color.toLowerCase()] ?? mix(color, surface.panel, 0.84);
}

export function displayItem(item: BoardItem, surface: Surface): BoardItem {
  if (!surface.dark || item.kind === "image") return item;
  const color = item.kind === "note" ? noteColor(item.color, surface) : displayColor(item.color, surface);
  const fill = item.fill && displayColor(item.fill, surface);
  if (item.color === color && item.fill === fill) return item;
  return { ...item, color, fill };
}
// The server cannot read browser preferences. Only predefined colors are written
// before hydration, so the access screen starts on the saved surface.
export function initialAppearanceScript() {
  const presets = surfaces.map((surface) => {
    const { accent, onAccent } = paletteFor({ surface: surface.id, accent: defaultAppearance.accent });
    const { id, dark, canvas, grid, panel, ink, muted } = surface;
    return { id, dark, colors: { canvas, grid, panel, ink, muted, accent, "on-accent": onAccent } };
  });
  return `(() => {
    const presets = ${JSON.stringify(presets)};
    for (const storage of ["sessionStorage","localStorage"]) {
      try {
        const saved = JSON.parse(window[storage].getItem("${appearanceKey}"));
        const surface = presets.find(p => p.id === saved?.surface);
        if (!surface || !/^#[0-9a-f]{6}$/i.test(saved.accent)) continue;
        const root = document.documentElement;
        root.dataset.surface = surface.id;
        root.dataset.tone = surface.dark ? "dark" : "light";
        for (const [key, value] of Object.entries(surface.colors)) root.style.setProperty("--" + key, value);
        break;
      } catch {}
    }
  })();`;
}

// Deterministic categorical colors on the board and in PNG. The generated
// tail avoids cycling back to the first hue on a busy board.
const series = ["#d53066", "#008775", "#8545d5", "#c66111", "#b934af", "#688413", "#99543c", "#097bca"];
const sequences = new Map<string, { colors: string[]; seen: Set<string>; next: number }>();
export function seriesColor(index: number, surface: Surface = surfaces[0]) {
  let seq = sequences.get(surface.id);
  if (!seq) {
    seq = { colors: [], seen: new Set(), next: 0 };
    sequences.set(surface.id, seq);
  }
  while (seq.colors.length <= index) {
    const i = seq.next++;
    const h = (i * 0.61803398875 % 1) * 6, l = 0.37 + 0.045 * (i % 4);
    const base = series[i] ?? "#" + [0, 8, 4].map(offset => {
      const k = (offset + 2 * h) % 12;
      const channel = l - 0.8 * Math.min(l, 1-l) * Math.max(-1, Math.min(k-3, 9-k, 1));
      return Math.round(255 * channel).toString(16).padStart(2, "0");
    }).join("");
    const color = readable(base, surface.canvas, surface.dark, surface.dark ? 5.5 : 3.2);
    if (seq.seen.has(color)) continue;
    seq.seen.add(color);
    seq.colors.push(color);
  }
  return seq.colors[index];
}
