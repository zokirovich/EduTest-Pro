"use client";

import "./globals.css";

import { ErrorView } from "@/components/error-view";

/** Root layout'ning o'zida xato bo'lsa — butun sahifa o'rniga (html/body shu yerda). */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="uz">
      <body className="bg-background text-foreground min-h-dvh antialiased">
        <ErrorView error={error} reset={reset} />
      </body>
    </html>
  );
}
