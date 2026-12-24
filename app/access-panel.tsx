"use client";
import { LegalLinks } from "./legal-links";
import { LanguagePicker, translator, useLanguage } from "./language";
import { currentLanguage } from "@/lib/language";
import { DEFAULT_PARTICIPANT_NAME, PARTICIPANT_NAME_LIMIT, participantName } from "@/lib/participant";
import { firstCharacters } from "@/lib/text-limits";
import { Wordmark } from "./wordmark";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Eye, EyeOff, LoaderCircle } from "lucide-react";

type Props = {
  loading?: boolean;
  invitation?: boolean;
  initialError?: string;
  onUnlock: (name: string) => void;
};

export function AccessPanel({ loading = false, invitation = false, initialError = "", onUnlock }: Props) {
  const { t } = useLanguage();
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);
  const message = error ?? initialError;

  useEffect(() => () => {
    pending.current?.abort();
    pending.current = null;
  }, []);

  function edit(value: string) {
    // An answer for the previous text must not overwrite a correction.
    pending.current?.abort();
    pending.current = null;
    setBusy(false);
    setError("");
    setPassword(value);
  }

  function rejectPassword() {
    setError(invitation ? "Неверный пароль приглашения." : "Неверный пароль. Попробуйте ещё раз.");
    input.current?.focus();
    input.current?.select();
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const value = password.trim();
    if (!value || pending.current) return;
    // The invitation service issues fixed-format codes. Local passwords have no such restriction.
    if (invitation && !/^[a-zA-Z0-9_-]{20}$/.test(value)) {
      rejectPassword();
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    const timer = setTimeout(() => controller.abort(), 6000);
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: value }),
        signal: controller.signal,
      });
      if (pending.current !== controller) return;
      if (response.status === 401) {
        rejectPassword();
        return;
      }
      const data = await response.json() as { authorized?: boolean; error?: string };
      if (pending.current !== controller) return;
      if (!response.ok || data.authorized !== true) {
        setError(data.error || "Не удалось открыть доску. Попробуйте ещё раз.");
        return;
      }
      setPassword("");
      // The user can switch languages while the password is being checked.
      const name = nameInput.current?.value.trim();
      onUnlock(participantName(name || translator(currentLanguage())(DEFAULT_PARTICIPANT_NAME)));
    } catch {
      if (pending.current === controller) {
        setError(controller.signal.aborted
          ? "Сервер не ответил за 6 секунд. Попробуйте ещё раз."
          : "Проверьте подключение и попробуйте ещё раз.");
      }
    } finally {
      clearTimeout(timer);
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }

  return (
    <main className="access-page">
      <div className="access-brand"><Wordmark /></div>
      <LanguagePicker />
      <section className="access-card">
        <h1>{t("Вход на доску")}</h1>
        {loading ? (
          <div className="access-loading" role="status">
            <LoaderCircle className="spin" size={20} />{t("Проверяем доступ…")}
          </div>
        ) : (
          <form onSubmit={submit}>
            <label htmlFor="participant-name">{t("Имя")}</label>
            <div className="access-field access-name">
              <input
                ref={nameInput}
                id="participant-name"
                name="nickname"
                autoComplete="nickname"
                onChange={event => {
                  event.target.value = firstCharacters(event.target.value, PARTICIPANT_NAME_LIMIT);
                }}
                placeholder={t(DEFAULT_PARTICIPANT_NAME)}
              />
            </div>
            <label htmlFor="board-password">{t("Пароль")}</label>
            <div className="access-field access-password">
              <input
                ref={input}
                id="board-password"
                name="password"
                type={visible ? "text" : "password"}
                autoComplete="current-password"
                autoFocus
                maxLength={128}
                value={password}
                onChange={event => edit(event.target.value)}
                placeholder={t("Введите пароль")}
                aria-invalid={!!error}
                aria-describedby={message ? "access-error" : undefined}
              />
              <button type="button" aria-label={visible ? t("Скрыть пароль") : t("Показать пароль")}
                onClick={() => setVisible(value => !value)}>
                {visible ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            {message && <div id="access-error" className="access-error" role="alert">{t(message)}</div>}
            <button className="primary-button access-submit" disabled={!password.trim() || busy} type="submit">
              {busy
                ? <><LoaderCircle size={17} className="spin" />{t("Проверяем пароль…")}</>
                : <>{t("Открыть доску")}<ArrowRight size={18} /></>}
            </button>
          </form>
        )}
        <LegalLinks />
      </section>
    </main>
  );
}
