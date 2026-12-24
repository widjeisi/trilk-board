const apple = { undo: "⌘Z", redo: "⇧⌘Z", paste: "⌘V", remove: "⌫" };
const standard = { undo: "Ctrl+Z", redo: "Ctrl+Y", paste: "Ctrl+V", remove: "Del" };

export function shortcutLabels(platform: string) {
  return /^(Mac|iPhone|iPad|iPod)/i.test(platform) ? apple : standard;
}

export function browserShortcuts() {
  if (typeof navigator === "undefined") return standard;
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  return shortcutLabels(nav.userAgentData?.platform || nav.platform || "");
}

type Key = Pick<KeyboardEvent, "code" | "key" | "ctrlKey" | "shiftKey" | "altKey" | "metaKey" | "isComposing">;

// Use the physical key for Russian and other non-Latin layouts.
export function letterKey(e: Pick<Key, "key" | "code">) {
  return /^Key[A-Z]$/.test(e.code) ? e.code.slice(3).toLowerCase() : e.key.toLowerCase();
}

export function historyShortcut(e: Key) {
  if (e.isComposing || e.altKey || e.ctrlKey === e.metaKey) return;
  const key = letterKey(e);
  if (key === "z") return e.shiftKey ? "redo" : "undo";
  if (e.ctrlKey && !e.shiftKey && key === "y") return "redo";
}
