import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";

import { messages } from "@/lib/i18n";

import "./globals.css";

export const metadata: Metadata = {
  title: { default: messages.app.name, template: `%s · ${messages.app.name}` },
  description: messages.app.tagline,
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#2f45c9",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Nonce'li CSP uchun barcha sahifalar dinamik render qilinadi: Next.js o'z skriptlariga
  // middleware yuborgan nonce'ni qo'yadi (statik HTML'da nonce bo'lmaydi va skriptlar bloklanadi).
  await headers();
  return (
    <html lang="uz">
      <body className="min-h-dvh font-sans">{children}</body>
    </html>
  );
}
