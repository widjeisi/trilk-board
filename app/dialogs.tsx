"use client";
import { LegalLinks } from "./legal-links";
import { LanguagePicker, useLanguage } from "./language";
import { OBJECT_UNITS, RESERVE_LIMIT, MAX_BOARD_ITEMS, MIN_INK_LIMIT, MAX_INK_LIMIT } from "@/lib/ink-buffer";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  Link2,
  Pencil,
  PenTool,
  ShieldCheck,
  Settings2,
  Lightbulb,
  Grid3X3,
  StickyNote,
  Trash2,
  Users,
  X,
  Zap,
} from "lucide-react";
import { firstCharacters, TITLE_LIMIT } from "@/lib/text-limits";
import { PARTICIPANT_NAME_LIMIT } from "@/lib/participant";
import type { BoardController } from "./use-board";

export type Modal = "drafts" | "share" | "settings" | "help" | "clear" | "name" | "rename" | null;
type Props = { board: BoardController; modal: Modal; close: () => void };
export function Dialogs(props: Props) {
  if (!props.modal) return null;
  return <DialogForm key={props.modal} {...props} />;
}
function DialogForm({ board: b, modal, close }: Props) {
  const { language, t } = useLanguage();
  const fmt = (n: number) => n.toLocaleString(language === "ru" ? "ru-RU" : "en-US");
  const [initial] = useState({ limit: b.limit, title: b.title });
  const [value, setValue] = useState(modal === "rename" ? b.title : modal === "name" ? b.name : "");
  const [copied, setCopied] = useState(false),
    [limit, setLimit] = useState(b.limit);
  const onClose = useRef(close);
  useEffect(() => {
    onClose.current = close;
  }, [close]);
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose.current();
      }
      if (e.key === "Tab") {
        const node = document.querySelector<HTMLElement>(".modal");
        const focusable = node?.querySelectorAll<HTMLElement>("button:not(:disabled),input,textarea");
        if (!focusable?.length) return;
        const first = focusable[0],
          last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", fn, true);
    (
      document.querySelector<HTMLElement>(".modal input:not([readonly]), .modal textarea") ||
      document.querySelector<HTMLElement>(".modal-close")
    )?.focus();
    return () => window.removeEventListener("keydown", fn, true);
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      document.querySelector<HTMLInputElement>("#share-link")?.select();
      b.notify("Скопируйте выделенную ссылку");
    }
  }
  return (
    <div
      className="modal-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section
        className={
          "modal " + (modal === "help" ? "help-modal" : modal === "settings" ? "settings-modal" : "")
        }
        role="dialog"
        aria-modal="true"
        aria-label={
          modal === "drafts"
            ? t("Черновики")
            : modal === "share"
              ? t("Ссылка для приглашения")
              : modal === "settings"
                ? t("Настройки")
                : t("Параметры доски")
        }
      >
        <button className="modal-close icon-button" onClick={close} aria-label={t("Закрыть")}>
          <X size={20} />
        </button>
        {modal === "drafts" && <DraftList board={b} close={close} />}
        {modal === "share" && (
          <>
            <div className="modal-icon">
              <Users size={25} />
            </div>
            <h2>{t("Пригласить на доску")}</h2>
            <p>{t("Отправьте ссылку — и начните работать на одной доске.")}</p>
            <label className="field-label" htmlFor="share-link">
              {t("Ссылка для приглашения")}
            </label>
            <div className="share-link">
              <Link2 size={17} />
              <input
                id="share-link"
                readOnly
                value={typeof location !== "undefined" ? location.href : ""}
                onFocus={(e) => e.target.select()}
              />
              <button onClick={copy} aria-label={t("Скопировать ссылку")}>
                {copied ? <Check size={19} /> : <Copy size={19} />}
              </button>
            </div>
            <button className="primary-button full" onClick={copy}>
              {copied ? <Check size={18} /> : <Copy size={17} />}{" "}
              {copied ? t("Ссылка скопирована") : t("Скопировать ссылку")}
            </button>
            <div className="access-note">
              <ShieldCheck size={17} />
              <span>
                {t("Участники смогут редактировать доску. Передавайте ссылку только тем, кому доверяете.")}
              </span>
            </div>
            <div className="people-list">
              <span className="live-dot" />
              <b>
                {language === "en"
                  ? `${b.people.length + 1} on the board now`
                  : `Сейчас на доске: ${b.people.length + 1}`}
              </b>
              <span>{[b.name, ...b.people.map((p) => p.name)].join(", ")}</span>
            </div>
          </>
        )}
        {modal === "settings" && (
          <>
            <h2>
              <Settings2 size={23} />
              {t("Настройки")}
            </h2>
            <h3>{t("Только для меня")}</h3>
            <div className="settings-language">
              <b>{t("Язык интерфейса")}</b>
              <LanguagePicker />
            </div>
            <label className="toggle-row">
              <Lightbulb size={19} />
              <span>
                <b>{t("Подсказки по построениям")}</b>
                <small>{t("Показывать следующий шаг на доске")}</small>
              </span>
              <input
                type="checkbox"
                role="switch"
                aria-label={t("Подсказки по построениям")}
                checked={b.constructionHints}
                onChange={(e) => b.setConstructionHints(e.target.checked)}
              />
              <i />
            </label>
            <label className="toggle-row">
              <Grid3X3 size={19} />
              <span>
                <b>{t("Точечная сетка")}</b>
                <small>{t("Показывать точки на холсте")}</small>
              </span>
              <input
                type="checkbox"
                role="switch"
                aria-label={t("Точечная сетка")}
                checked={b.grid}
                onChange={(e) => b.setGrid(e.target.checked)}
              />
              <i />
            </label>
            <div className="settings-divider" />
            <h3>{t("Для всех участников")}</h3>
            <div className="range-label">
              <label htmlFor="ink-limit">{t("Буфер доски")}</label>
              <b>
                {fmt(limit)} {t("ед.")}
              </b>
            </div>
            <input
              id="ink-limit"
              className="range-input"
              type="range"
              min={MIN_INK_LIMIT}
              max={MAX_INK_LIMIT}
              step="1000"
              value={limit}
              aria-valuetext={fmt(limit) + t(" единиц")}
              onChange={(e) => setLimit(Number(e.target.value))}
            />
            <div className="range-extents">
              <span>{fmt(MIN_INK_LIMIT)}</span>
              <span>{fmt(MAX_INK_LIMIT)}</span>
            </div>
            <div className="buffer-usage">
              <span>
                {language === "en"
                  ? `${fmt(b.inkCount)} of ${fmt(b.limit)} units used`
                  : `Занято ${fmt(b.inkCount)} из ${fmt(b.limit)} ед.`}
              </span>
              <b>{Math.min(100, Math.round((100 * b.inkCount) / b.limit))}%</b>
            </div>
            <progress aria-label={t("Заполнение буфера")} max={b.limit} value={b.inkCount} />
            <div className="buffer-usage">
              <span>{t("Скрытый резерв")}</span>
              <b>
                {fmt(b.reserveUnits)} {t("из")} {fmt(RESERVE_LIMIT)} {t("ед.")}
              </b>
            </div>
            <progress aria-label={t("Заполнение резерва")} max={RESERVE_LIMIT} value={b.reserveUnits} />
            <div className="buffer-usage">
              <span>{t("Объекты на доске")}</span>
              <b>
                {b.items.length} {t("из")} {MAX_BOARD_ITEMS}
              </b>
            </div>
            {b.reserveUnits > 0 && (
              <>
                <button
                  type="button"
                  className="secondary-button full"
                  disabled={
                    !b.ready ||
                    !!b.pendingCount ||
                    limit !== b.limit ||
                    b.items.length >= MAX_BOARD_ITEMS ||
                    b.inkCount >= b.limit
                  }
                  onClick={() => b.settings(b.limit, b.limit, true)}
                >
                  {t("Вернуть из резерва")}
                </button>
                <small role="status">
                  {b.items.length >= MAX_BOARD_ITEMS
                    ? t("Достигнут предел объектов. Освободите место на доске.")
                    : limit !== b.limit
                      ? t("Сначала сохраните новый лимит.")
                      : b.inkCount >= b.limit
                        ? t("Увеличьте лимит или освободите место на доске.")
                        : t("Вернутся только объекты, для которых хватает места вместе с опорами.")}
                </small>
              </>
            )}
            <div className="settings-footnote" role="status">
              {limit < b.inkCount && limit < initial.limit && (
                <strong>
                  {t(
                    "После сохранения старые объекты исчезнут с доски. Часть может удалиться навсегда.",
                  )}{" "}
                </strong>
              )}
              {language === "en"
                ? `Each character or pen point uses 1 unit. Other objects use ${OBJECT_UNITS} units each. Older objects move to the reserve. When the reserve fills up, the oldest objects are permanently deleted. Strokes over ${fmt(RESERVE_LIMIT)} points cannot enter the reserve.`
                : `Символ текста или точка пера — 1 единица, другой объект — ${OBJECT_UNITS}. Старые объекты уходят в резерв. При переполнении резерва старейшие записи удаляются навсегда. Штрих длиннее ${fmt(RESERVE_LIMIT)} точек в резерв не попадает.`}
            </div>
            <button
              className="primary-button full"
              onClick={() => {
                if (limit !== initial.limit) b.settings(limit, initial.limit);
                close();
              }}
            >
              {limit === initial.limit ? t("Готово") : t("Сохранить лимит")}
            </button>
            <LegalLinks />
          </>
        )}
        {modal === "help" && (
          <>
            <div className="modal-icon">
              <Pencil size={25} />
            </div>
            <h2>{t("Инструменты и сочетания клавиш")}</h2>
            <div className="help-cards">
              <div>
                <PenTool size={21} />
                <b>{t("Пишите от руки")}</b>
                <p>
                  {t(
                    "Перо и маркер — с плавными линиями и фиксированной толщиной. Чтобы выделить группу, выберите стрелку и протяните рамку с пустого места. Заливка окрашивает фигуры и замкнутые области. Два пальца меняют масштаб.",
                  )}
                </p>
              </div>
              <div>
                <StickyNote size={21} />
                <b>{t("Собирайте мысли")}</b>
                <p>
                  {t(
                    "Нажмите T для текста или N для стикера и начните писать на холсте. Выделите фрагмент, чтобы изменить его начертание. Для изменения ширины потяните за боковые маркеры. Нажмите за пределами рамки, чтобы сохранить.",
                  )}
                </p>
              </div>
              <div>
                <Users size={21} />
                <b>{t("Думайте вместе")}</b>
                <p>
                  {t(
                    "Нажмите «Поделиться» и отправьте ссылку. Каждый штрих появляется целиком после завершения.",
                  )}
                </p>
              </div>
              <div>
                <Zap size={21} />
                <b>{t("Оставляйте место")}</b>
                <p>
                  {t(
                    "Старые объекты переходят в скрытый резерв. Увеличьте лимит в настройках, чтобы вернуть их на доску.",
                  )}
                </p>
              </div>
            </div>
            <div className="shortcut-grid">
              <span>
                {t("Перо")}
                <kbd>P</kbd>
              </span>
              <span>
                {t("Маркер")}
                <kbd>M</kbd>
              </span>
              <span>
                {t("Заливка")}
                <kbd>B</kbd>
              </span>
              <span>
                {t("Геометрия")}
                <kbd>G</kbd>
              </span>
              <span>
                {t("Выбор и рамка")}
                <kbd>V</kbd>
              </span>
              <span>
                {t("Стикер")}
                <kbd>N</kbd>
              </span>
              <span>
                {t("Ластик")}
                <kbd>E</kbd>
              </span>
              <span>
                {t("Отменить")}
                <kbd>{b.shortcuts.undo}</kbd>
              </span>
              <span>
                {t("Повторить")}
                <kbd>{b.shortcuts.redo}</kbd>
              </span>
              <span>
                {t("Удалить")}
                <kbd>{b.shortcuts.remove}</kbd>
              </span>
              <span>
                {t("Изображение")}
                <kbd>{b.shortcuts.paste}</kbd>
              </span>
            </div>
            <button className="primary-button full" onClick={close}>
              {t("К идеям")}
              <ArrowRight size={17} />
            </button>
          </>
        )}
        {modal === "clear" && (
          <>
            <div className="modal-icon">
              <Trash2 size={25} />
            </div>
            <h2>{t("Начать с чистого холста?")}</h2>
            <p>
              {t(
                "Все объекты на доске и в скрытом резерве будут удалены у всех участников. Это действие нельзя отменить. Перед очисткой можно экспортировать доску в PNG.",
              )}
            </p>
            <button className="secondary-button full" onClick={b.exportPNG}>
              <Download size={17} />
              {t("Экспортировать PNG")}
            </button>
            <button
              className="primary-button danger-button full"
              onClick={() => {
                b.clear();
                close();
              }}
            >
              {t("Очистить доску")}
            </button>
          </>
        )}
        {(modal === "name" || modal === "rename") && (
          <>
            <div className="modal-icon">{modal === "name" ? <Users size={25} /> : <Pencil size={25} />}</div>
            <h2>{modal === "name" ? t("Как вас называть?") : t("Название доски")}</h2>
            <p>
              {modal === "name"
                ? t("Это имя увидят другие участники рядом с вашим курсором.")
                : t("Дайте вашему пространству имя.")}
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!value.trim()) return;
                if (modal === "name") b.changeName(value.trim());
                else b.rename(value.trim(), initial.title);
                close();
              }}
            >
              <input
                autoFocus
                className="text-input"
                placeholder={modal === "name" ? t("Ваше имя") : t("Название")}
                value={value}
                onChange={(e) =>
                  setValue(
                    firstCharacters(e.target.value, modal === "name" ? PARTICIPANT_NAME_LIMIT : TITLE_LIMIT),
                  )
                }
              />
              <button className="primary-button full" type="submit" disabled={!value.trim()}>
                {t("Сохранить")}
                <Check size={17} />
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
}

function DraftList({ board: b, close }: Pick<Props, "board" | "close">) {
  const { t } = useLanguage();
  const [copied, setCopied] = useState("");
  const [removing, setRemoving] = useState("");
  return (
    <>
      <h2>{t("Черновики")}</h2>
      <p>{t("Эти изменения не отправлены на доску. Проверьте их перед удалением.")}</p>
      <div className="draft-list">
        {b.unsent.map((write) => {
          const id = write.body.operationId;
          const item = write.body.op === "put" ? write.body.item : undefined;
          const text = item && (item.kind === "note" || item.kind === "text") ? item.text : undefined;
          return (
            <section key={id}>
              <small>{t(write.failure || "Изменение не сохранено")}</small>
              {text && <textarea readOnly aria-label={t("Текст черновика")} value={text} rows={3} />}
              <div>
                {text && (
                  <button
                    className="secondary-button"
                    onClick={async (event) => {
                      const field = event.currentTarget.closest("section")?.querySelector("textarea");
                      try {
                        await navigator.clipboard.writeText(text);
                        setCopied(id);
                      } catch {
                        field?.select();
                        b.notify("Скопируйте выделенный текст");
                      }
                    }}
                  >
                    {copied === id ? t("Скопировано") : t("Скопировать")}
                  </button>
                )}
                {text && item && (
                  <button
                    className="secondary-button"
                    onClick={() => {
                      close();
                      const { view, dimensions } = b;
                      b.openTextEditor(
                        {
                          ...item,
                          id: crypto.randomUUID(),
                          commit: undefined,
                          version: undefined,
                          created: undefined,
                          x: (dimensions.w / 2 - view.x) / view.z - (item.w ?? 200) / 2,
                          y: (dimensions.h / 2 - view.y) / view.z,
                        },
                        true,
                      );
                    }}
                  >
                    {t("Открыть как копию")}
                  </button>
                )}
                <button
                  className="secondary-button danger"
                  disabled={!!removing}
                  onClick={async () => {
                    if (!window.confirm(t("Удалить этот черновик с устройства?"))) return;
                    setRemoving(id);
                    const removed = await b.discardDraft(write);
                    setRemoving("");
                    if (removed && b.unsent.length === 1) close();
                  }}
                >
                  {t("Удалить черновик")}
                </button>
              </div>
            </section>
          );
        })}
      </div>
      <button className="primary-button full" onClick={b.exportDrafts}>
        {t("Скачать черновики")} ({b.unsent.length})
      </button>
    </>
  );
}
