"use client";
import { useLanguage } from "./language";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check, Pipette, RotateCcw, UserRound, X } from "lucide-react";
import {
  accents,
  appearanceKey,
  contrast,
  defaultAppearance,
  paletteFor,
  parseAppearance,
  surfaces,
  type Appearance,
} from "@/lib/appearance";

function readAppearance() {
  if (typeof window !== "undefined") {
    for (const store of ["sessionStorage", "localStorage"] as const) {
      try {
        const saved = parseAppearance(window[store].getItem(appearanceKey));
        if (saved) return saved;
      } catch {
        /* Storage may be unavailable in a private window. */
      }
    }
  }
  return defaultAppearance;
}

export function useAppearance() {
  const [settings, setSettings] = useState(readAppearance);
  const palette = useMemo(() => paletteFor(settings), [settings]);
  useLayoutEffect(() => {
    const root = document.documentElement;
    const { surface, accent, onAccent } = palette;
    root.dataset.surface = surface.id;
    root.dataset.tone = surface.dark ? "dark" : "light";
    for (const key of ["canvas", "panel", "grid", "ink", "muted"] as const)
      root.style.setProperty("--" + key, surface[key]);
    root.style.setProperty("--accent", accent);
    root.style.setProperty("--on-accent", onAccent);
    // Freeze this tab's choice even if a different participant updates the browser default.
    try {
      sessionStorage.setItem(appearanceKey, JSON.stringify(settings));
    } catch {
      /* In-memory preferences still work. */
    }
  }, [palette, settings]);

  function choose(next: Appearance) {
    setSettings(next);
    try {
      localStorage.setItem(appearanceKey, JSON.stringify(next));
    } catch {
      /* Keep the tab's own preference. */
    }
  }
  return { settings, palette, choose };
}

type Controls = ReturnType<typeof useAppearance>;
export function AppearanceDialog({
  appearance: { settings, choose },
  onDismiss,
}: {
  appearance: Controls;
  onDismiss: () => void;
}) {
  const { t } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    dialog.current?.showModal();
  }, []);
  const active = accents.find((a) => a.value === settings.accent);
  return (
    <dialog
      ref={dialog}
      role="dialog"
      className="appearance-dialog"
      aria-labelledby="appearance-title"
      onClose={onDismiss}
      onClick={(event) => {
        if (event.target === event.currentTarget) dialog.current?.close();
      }}
    >
      <section>
        <header>
          <h2 id="appearance-title">{t("Оформление")}</h2>
          <button
            className="icon-button"
            aria-label={t("Закрыть оформление")}
            onClick={() => dialog.current?.close()}
          >
            <X size={19} />
          </button>
        </header>
        <fieldset>
          <legend>{t("Цвет доски")}</legend>
          <div className="surface-options">
            {surfaces.map((s) => {
              const selected = settings.surface === s.id;
              const preview = paletteFor({ ...settings, surface: s.id });
              return (
                <button
                  key={s.id}
                  aria-pressed={selected}
                  onClick={() => choose({ ...settings, surface: s.id })}
                >
                  <span
                    className="surface-sample"
                    style={{
                      backgroundColor: s.canvas,
                      backgroundImage: "radial-gradient(" + s.grid + " 1px, transparent 1px)",
                      color: preview.accent,
                    }}
                  >
                    <svg width="53" height="32" viewBox="0 0 53 32" aria-hidden="true">
                      <path
                        d="M5 22C16 13 25 4 26 8C27 12 15 24 19 25C23 26 35 10 37 13C39 16 31 22 35 22C38 22 43 18 48 17"
                        stroke="currentColor"
                        fill="none"
                        strokeWidth="2.7"
                        strokeLinecap="round"
                      />
                    </svg>
                    {selected && (
                      <i>
                        <Check size={11} strokeWidth={3.2} />
                      </i>
                    )}
                  </span>
                  {t(s.name)}
                </button>
              );
            })}
          </div>
        </fieldset>
        <fieldset>
          <legend>
            {t("Цвет интерфейса")} <span>{active ? t(active.name) : settings.accent.toUpperCase()}</span>
          </legend>
          <div className="accent-options">
            {accents.map((a) => (
              <button
                key={a.value}
                aria-label={t(a.name)}
                title={t(a.name)}
                aria-pressed={a === active}
                style={{
                  backgroundColor: a.value,
                  color: contrast(a.value, "#ffffff") >= 3 ? "white" : "#171719",
                }}
                onClick={() => choose({ ...settings, accent: a.value })}
              >
                {a === active && <Check size={16} strokeWidth={2.8} />}
              </button>
            ))}
            <label className="custom-accent" title={t("Свой цвет интерфейса")} data-active={!active}>
              <Pipette size={15} />
              <input
                type="color"
                aria-label={t("Свой цвет интерфейса")}
                value={settings.accent}
                onChange={(event) => choose({ ...settings, accent: event.target.value })}
              />
            </label>
          </div>
        </fieldset>
        <footer>
          <span>
            <UserRound size={15} />
            {t("Только для вас")}
          </span>
          <button onClick={() => choose(defaultAppearance)}>
            <RotateCcw size={14} />
            {t("Сбросить")}
          </button>
        </footer>
      </section>
    </dialog>
  );
}
