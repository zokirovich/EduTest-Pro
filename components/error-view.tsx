"use client";

import { RefreshCw, WifiOff, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { UNAVAILABLE_DIGEST } from "@/lib/errors/unavailable";
import { messages } from "@/lib/i18n";

const em = messages.errorPage;

/** Brauzerdagi xatoni serverga yuboradi (log + Sentry). Hech qachon xato tashlamaydi. */
function reportClientError(error: Error & { digest?: string }) {
  try {
    const body = JSON.stringify({
      message: error.message?.slice(0, 500) ?? "",
      digest: error.digest?.slice(0, 100),
      path: window.location.pathname.slice(0, 300),
      stack: error.stack?.slice(0, 4000),
    });
    void fetch("/api/client-errors", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // monitoring ishlamasa ham foydalanuvchiga xato sahifasi ko'rinishi kerak
  }
}

/**
 * Xato sahifasi mazmuni (app/error.tsx va app/global-error.tsx).
 * "Server bilan aloqa yo'q" (tarmoq) va kutilmagan xato alohida ko'rsatiladi: birinchisida
 * foydalanuvchi tizimdan chiqmagan, faqat qayta urinishi kerak.
 */
export function ErrorView({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const unavailable = error.digest === UNAVAILABLE_DIGEST;

  useEffect(() => {
    if (!unavailable) reportClientError(error);
  }, [error, unavailable]);

  const Icon = unavailable ? WifiOff : TriangleAlert;

  return (
    <div
      role="alert"
      data-testid={unavailable ? "error-unavailable" : "error-generic"}
      className="mx-auto flex min-h-[60dvh] max-w-md flex-col items-center justify-center gap-4 px-6 py-12 text-center"
    >
      <span className="bg-warning/15 text-warning flex size-14 items-center justify-center rounded-full">
        <Icon className="size-7" aria-hidden />
      </span>
      <h1 className="text-2xl font-semibold">
        {unavailable ? em.unavailableTitle : em.genericTitle}
      </h1>
      <p className="text-muted-foreground">{unavailable ? em.unavailableText : em.genericText}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button
          type="button"
          disabled={pending}
          onClick={() =>
            startTransition(() => {
              router.refresh();
              reset();
            })
          }
          data-testid="error-retry"
        >
          <RefreshCw aria-hidden className={pending ? "animate-spin" : undefined} />
          {em.retry}
        </Button>
        <Button asChild variant="outline">
          <Link href="/">{em.home}</Link>
        </Button>
      </div>
      {!unavailable && error.digest ? (
        <p className="text-muted-foreground text-xs">
          {em.code}: <code className="font-mono">{error.digest}</code>
        </p>
      ) : null}
    </div>
  );
}
