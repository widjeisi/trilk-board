"use client";

import { useSyncExternalStore } from "react";
import { currentLanguage, setLanguage, subscribeLanguage, type Language } from "@/lib/language";
import { english } from "@/lib/english";

// The server cannot read the browser's saved preference.
const serverLanguage = () => null;
const russian = (text: string) => text;

export function translator(language: Language) {
  return language === "en" ? english : russian;
}

export function useLanguage() {
  const snapshot = useSyncExternalStore<Language | null>(subscribeLanguage, currentLanguage, serverLanguage);
  const language = snapshot ?? "ru";
  return { language, ready: snapshot !== null, t: translator(language) };
}

export function LanguagePicker() {
  const { language, t } = useLanguage();
  return (
    <div className="language-picker" role="group" aria-label={t("Язык интерфейса")}>
      {(["en", "ru"] as const).map(code => (
        <button
          type="button"
          key={code}
          lang={code}
          aria-pressed={code === language}
          onClick={() => setLanguage(code)}
        >
          {code === "en" ? "English" : "Русский"}
        </button>
      ))}
    </div>
  );
}
