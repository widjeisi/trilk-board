import { useLanguage } from "./language";

declare const TRILK_SOURCE_URL: string;
const repository = "https://github.com/widjeisi/trilk-board";
const override = typeof TRILK_SOURCE_URL === "string" ? TRILK_SOURCE_URL : "";

export function LegalLinks() {
  const { t } = useLanguage();
  return (
    <nav className="legal-links" aria-label={t("Лицензии и исходный код")}>
      <a href={override || repository} target="_blank" rel="noopener noreferrer">{t("Исходный код")}</a>
      <a href="/LICENSE.txt" target="_blank" rel="noopener noreferrer">AGPL-3.0</a>
      <a href="/THIRD_PARTY_NOTICES.txt" target="_blank" rel="noopener noreferrer">{t("Сторонние лицензии")}</a>
    </nav>
  );
}
