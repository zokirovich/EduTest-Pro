import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";

import { messages } from "@/lib/i18n";
import { parseTheme, SYSTEM_THEME_SCRIPT, THEME_COOKIE } from "@/lib/theme";

import "./globals.css";

export const metadata: Metadata = {
  title: { default: messages.app.name, template: `%s · ${messages.app.name}` },
  description: messages.app.tagline,
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#1e3a8a" },
    { media: "(prefers-color-scheme: dark)", color: "#0b1220" },
  ],
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Nonce'li CSP uchun barcha sahifalar dinamik render qilinadi: Next.js o'z skriptlariga
  // middleware yuborgan nonce'ni qo'yadi (statik HTML'da nonce bo'lmaydi va skriptlar bloklanadi).
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);

  return (
    <html lang="uz" className={theme === "dark" ? "dark" : undefined} suppressHydrationWarning>
      <head>
        {theme === "system" ? (
          // Brauzer xavfsizlik uchun nonce qiymatini DOM'dan yashiradi (""), shuning uchun
          // React hydration'da farq ko'radi — bu kutilgan holat, ogohlantirish o'chiriladi.
          <script
            nonce={nonce}
            suppressHydrationWarning
            dangerouslySetInnerHTML={{ __html: SYSTEM_THEME_SCRIPT }}
          />
        ) : null}
      </head>
      <body className="min-h-dvh font-sans">{children}</body>
    </html>
  );
}
