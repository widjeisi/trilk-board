import type { ReactNode } from "react";
import { initialAppearanceScript } from "@/lib/appearance";
import "./globals.css";
import "./appearance.css";
import "./geometry-guide.css";
import "./settings.css";
import "./typography.css";
import "./interface.css";

export const metadata = {
  title: "Trilk",
  description: "Совместная бесконечная доска с поддержкой мыши, пера и сенсорного экрана.",
  icons: { icon: "/favicon.svg?v=2", shortcut: "/favicon.svg?v=2" },
};

export default function BoardLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="und" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: initialAppearanceScript() }} />
      </head>
      <body className="antialiased">{children}</body>
    </html>
  );
}
