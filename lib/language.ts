export type Language = "ru" | "en";
const key = "trilk-ui-language";
let selected: Language | undefined;

// A new tab inherits the last choice. Changing one tab keeps other sessions independent.
export function currentLanguage(): Language {
  if (typeof window === "undefined" || !window.navigator) return "ru";
  if (selected) return selected;
  try {
    const saved = window.localStorage.getItem(key);
    if (saved === "en" || saved === "ru") {
      selected = saved;
      return saved;
    }
  } catch {
    // The preference still works for this tab if storage is unavailable.
  }
  selected = window.navigator.language.toLowerCase().split("-")[0] === "ru" ? "ru" : "en";
  return selected;
}

export function setLanguage(language: Language) {
  selected = language;
  try {
    window.localStorage.setItem(key, language);
  } catch {
    // Private browsing may block storage.
  }
  window.dispatchEvent(new Event(key));
}

export function subscribeLanguage(listener: () => void) {
  window.addEventListener(key, listener);
  return () => window.removeEventListener(key, listener);
}

// Geometry stores no translated text. Format only the generated measurement labels.
export function measurement(text: string, language: Language) {
  if (language === "ru") return text;
  return text.replace(/(\d),(\d)/g, "$1.$2").replace(/ ед\.$/, " u");
}
