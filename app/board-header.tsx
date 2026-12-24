"use client";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import {
  ArrowUpRight,
  ChevronDown,
  LoaderCircle,
  MoreHorizontal,
  Palette,
  Plus,
  Trash2,
  Users,
  X,
  Zap,
  Pencil,
  Download,
  Shapes,
  ImagePlus,
  PenLine,
  Feather,
  LockKeyhole,
  CloudCheck,
  WifiOff,
} from "lucide-react";
import { BLUE } from "@/lib/board";
import { displayColor } from "@/lib/appearance";
import { firstCharacters } from "@/lib/text-limits";
import { AppearanceDialog, type useAppearance } from "./appearance";
import { Wordmark } from "./wordmark";
import { useLanguage } from "./language";
import type { BoardController } from "./use-board";
import type { Modal } from "./dialogs";

type Status = Pick<
  BoardController,
  "roomId" | "connected" | "ready" | "uploadCount" | "pendingCount" | "saveError" | "unsentCount" | "edit"
>;
function saveStatus(b: Status) {
  if (!b.roomId) return { label: "Создаём доску…", icon: LoaderCircle };
  if (b.unsentCount) return { label: "Есть неотправленные изменения", icon: Download, warning: true };
  if (b.saveError) return { label: "Ошибка сохранения", icon: WifiOff, warning: true };
  if (!b.connected) return { label: "Подключение…", icon: WifiOff, warning: true };
  if (b.uploadCount) return { label: "Загружаем…", icon: LoaderCircle };
  if (b.pendingCount) return { label: "Сохраняем…", icon: LoaderCircle };
  if (!b.ready) return { label: "Обновляем…", icon: LoaderCircle };
  if (b.edit) return { label: "Редактирование", icon: Pencil };
  return { label: "Всё сохранено", icon: CloudCheck };
}
type Props = {
  board: Status &
    Pick<
      BoardController,
      | "autoShapes"
      | "calligraphy"
      | "exportPNG"
      | "lockBoard"
      | "name"
      | "newBoard"
      | "people"
      | "prepareClear"
      | "realtimeStatus"
      | "roomId"
      | "title"
      | "toggleAutoShapes"
      | "toggleCalligraphy"
      | "toggleShapePreference"
      | "unsentCount"
    >;
  appRef: RefObject<HTMLElement | null>;
  imageInput: RefObject<HTMLInputElement | null>;
  appearance: ReturnType<typeof useAppearance>;
  geometryOpen: boolean;
  modal: Modal;
  setModal: (modal: Modal) => void;
};
export function BoardHeader({
  board: b,
  appRef,
  imageInput,
  appearance,
  geometryOpen,
  modal,
  setModal,
}: Props) {
  const { language, t } = useLanguage();
  const surface = appearance.palette.surface;
  const [menu, setMenu] = useState(false);
  const [showWritingModes, setShowWritingModes] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const status = saveStatus(b);
  const StatusIcon = status.icon;
  function toggleMenu(event: React.MouseEvent<HTMLButtonElement>) {
    trigger.current = event.currentTarget;
    setShowWritingModes(false);
    setMenu(!menu);
  }
  const writingButton = useRef<HTMLButtonElement>(null);
  const writingPanel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const root = appRef.current;
    const button = writingButton.current;
    const panel = writingPanel.current;
    if (!showWritingModes || !root || !button || !panel) return;

    const align = () => {
      const x = button.getBoundingClientRect().left - root.getBoundingClientRect().left;
      const limit = root.clientWidth - panel.offsetWidth - 10;
      panel.style.left = Math.max(10, Math.min(x, limit)) + "px";
    };
    align();
    // Status text and participants can shift the button without resizing the board.
    const observer = new ResizeObserver(align);
    observer.observe(root);
    const actions = button.closest(".header-actions");
    if (actions) observer.observe(actions);
    return () => observer.disconnect();
  }, [showWritingModes, appRef]);

  useEffect(() => {
    if (!menu) return;
    const toolbar = appRef.current?.querySelector(".toolbar");
    const dismiss = () => setMenu(false);
    toolbar?.addEventListener("click", dismiss);
    return () => toolbar?.removeEventListener("click", dismiss);
  }, [menu, appRef]);

  const [showAppearance, setShowAppearance] = useState(false);
  function openAppearance() {
    setMenu(false);
    setShowWritingModes(false);
    setShowAppearance(true);
  }

  useEffect(() => {
    if (modal || showAppearance || !(menu || showWritingModes)) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
      if (event.target instanceof Element && event.target.closest(".inline-editor,[role=dialog]")) return;
      event.preventDefault();
      event.stopPropagation();
      if (menu) {
        setMenu(false);
        trigger.current?.focus();
      } else {
        setShowWritingModes(false);
        writingButton.current?.focus();
      }
    };
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  }, [menu, showWritingModes, modal, showAppearance]);
  return (
    <>
      <header className="topbar">
        <div className="board-identity">
          <button className="brand" onClick={toggleMenu} aria-expanded={menu} aria-label={t("Меню доски")}>
            <Wordmark />
          </button>
          <span className="header-divider" />
          <button className="board-title" onClick={() => setModal("rename")}>
            <span>{b.title}</span>
            <ChevronDown size={14} />
          </button>
          <button
            className="icon-button menu-trigger"
            aria-label={t("Действия с доской")}
            onClick={toggleMenu}
            aria-expanded={menu}
          >
            <MoreHorizontal size={22} />
          </button>
        </div>
        <div className="header-actions">
          {/* Keep changing participant counts on the free side of the controls. */}
          {b.people.length > 0 && (
            <div className="avatars">
              {b.people.slice(0, 2).map((p) => (
                <span
                  key={p.id}
                  className="avatar"
                  title={p.name}
                  style={
                    p.color === BLUE
                      ? undefined
                      : { background: p.color + "22", color: displayColor(p.color, surface) }
                  }
                >
                  {firstCharacters(p.name, 2).toUpperCase()}
                </span>
              ))}
              {b.people.length > 2 && <span className="avatar">+{b.people.length - 2}</span>}
            </div>
          )}
          {b.realtimeStatus.peers > 0 && (
            <span
              className="realtime-badge"
              title={
                language === "en"
                  ? `Latency ${b.realtimeStatus.rtt ?? "…"} ms`
                  : `Быстрое соединение: ${b.realtimeStatus.rtt ?? "…"} мс`
              }
            >
              <Zap size={13} />
              <span>{t("В реальном времени")}</span>
            </span>
          )}
          <button
            className="appearance-trigger icon-button"
            title={t("Оформление")}
            aria-label={t("Оформление")}
            aria-haspopup="dialog"
            aria-expanded={showAppearance}
            onClick={openAppearance}
          >
            <Palette size={19} />
          </button>
          <div className="writing-switch">
            <button
              ref={writingButton}
              className={"writing-toggle " + (b.calligraphy || b.autoShapes ? "enabled" : "")}
              aria-label={t("Режимы письма")}
              aria-expanded={showWritingModes}
              onClick={() => {
                setMenu(false);
                setShowWritingModes((value) => !value);
              }}
            >
              <PenLine size={18} />
              <span>{t("Режимы письма")}</span>
              <ChevronDown size={13} />
            </button>
          </div>
          <div
            className={"save-status " + (status.warning ? "is-offline" : "")}
            role="status"
            title={t(status.label)}
          >
            <StatusIcon className={status.icon === LoaderCircle ? "spin" : undefined} size={17} />
            <span>{t(status.label)}</span>
          </div>
          <span className="header-divider desktop-divider" />
          <div className="avatars">
            <button className="avatar self" title={t("Ваше имя")} onClick={() => setModal("name")}>
              {firstCharacters(b.name, 2).toUpperCase()}
            </button>
          </div>
          <button
            className="share-button"
            aria-label={t("Поделиться")}
            onClick={() => setModal("share")}
            disabled={!b.roomId}
          >
            <Users size={17} />
            <span>{t("Поделиться")}</span>
            <ArrowUpRight size={17} />
          </button>
        </div>
      </header>
      {showWritingModes && (
        <section
          ref={writingPanel}
          className="writing-panel writing-modes floating-panel"
          aria-label={t("Режимы письма")}
        >
          <div className="writing-heading">
            <PenLine size={18} />
            <b>{t("Режимы письма")}</b>
            <button
              className="icon-button small"
              aria-label={t("Свернуть режимы письма")}
              onClick={() => setShowWritingModes(false)}
            >
              <X size={15} />
            </button>
          </div>
          <div className="writing-switches">
            {[
              {
                label: t("Ровные фигуры"),
                description: t("Овалы, многоугольники и звёзды"),
                on: b.autoShapes,
                toggle: geometryOpen ? b.toggleShapePreference : b.toggleAutoShapes,
                Icon: Shapes,
              },
              {
                label: t("Каллиграфия"),
                description: t("Контрастные линии без нажима"),
                on: b.calligraphy,
                toggle: b.toggleCalligraphy,
                Icon: Feather,
              },
            ].map(({ label, description, on, toggle, Icon }) => (
              <button
                key={label}
                className={"writing-mode-switch " + (on ? "enabled" : "")}
                role="switch"
                aria-label={label}
                aria-checked={on}
                onClick={toggle}
              >
                <Icon size={18} />
                <span>
                  <b>{label}</b>
                  <small>{description}</small>
                </span>
                <i aria-hidden="true" />
              </button>
            ))}
          </div>
          {b.autoShapes && (
            <div className="writing-caption">
              {t(
                "Замкните контур одним или несколькими штрихами. Прямые линии выравниваются через 0,9 с. Чтобы вернуть исходные штрихи, нажмите «Отменить».",
              )}
            </div>
          )}
        </section>
      )}
      {showAppearance && (
        <AppearanceDialog appearance={appearance} onDismiss={() => setShowAppearance(false)} />
      )}
      {menu && (
        <>
          <button className="click-away" aria-label={t("Закрыть меню")} onClick={() => setMenu(false)} />
          <div className="board-menu floating-panel">
            <p>{t("Ваше пространство")}</p>
            <button onClick={b.newBoard}>
              <Plus size={17} />
              {t("Новая доска")}
            </button>
            <button onClick={openAppearance}>
              <Palette size={17} />
              {t("Оформление")}
            </button>
            <button
              onClick={() => {
                setModal("rename");
                setMenu(false);
              }}
            >
              <Pencil size={17} />
              {t("Переименовать")}
            </button>
            <button
              onClick={() => {
                setMenu(false);
                imageInput.current?.click();
              }}
            >
              <ImagePlus size={17} />
              {t("Вставить изображение")}
            </button>
            <button
              onClick={() => {
                b.exportPNG();
                setMenu(false);
              }}
            >
              <Download size={17} />
              {t("Экспортировать PNG")}
            </button>
            {b.unsentCount > 0 && (
              <button
                onClick={() => {
                  setMenu(false);
                  setModal("drafts");
                }}
              >
                <Download size={17} />
                {t("Черновики")} ({b.unsentCount})
              </button>
            )}
            <button onClick={b.lockBoard}>
              <LockKeyhole size={17} />
              {t("Закрыть доступ на устройстве")}
            </button>
            <div className="menu-separator" />
            <button
              className="danger"
              onClick={() => {
                b.prepareClear();
                setModal("clear");
                setMenu(false);
              }}
            >
              <Trash2 size={17} />
              {t("Очистить доску")}
            </button>
          </div>
        </>
      )}
    </>
  );
}
