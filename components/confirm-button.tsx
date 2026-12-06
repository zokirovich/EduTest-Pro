"use client";

import { Loader2 } from "lucide-react";
import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { messages } from "@/lib/i18n";

/**
 * Xavfli amal uchun ikki bosqichli tugma: 1-bosish — tasdiqlash so'raladi, 2-bosish — bajariladi.
 * Brauzerning confirm() oynasi ishlatilmaydi (mobilda noqulay, avtomatik testlarni to'xtatadi).
 */
export function ConfirmButton({
  label,
  confirmLabel = messages.common.confirmDelete,
  icon,
  variant = "destructive",
  onConfirm,
  testId,
}: {
  label: string;
  confirmLabel?: string;
  icon?: React.ReactNode;
  variant?: "destructive" | "outline" | "default";
  onConfirm: () => Promise<string | null>;
  testId?: string;
}) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!asking) {
    return (
      <div className="flex flex-col gap-2">
        <Button
          type="button"
          variant={variant === "destructive" ? "outline" : variant}
          className={
            variant === "destructive"
              ? "border-destructive/40 text-destructive hover:bg-destructive-soft"
              : undefined
          }
          onClick={() => {
            setError(null);
            setAsking(true);
          }}
          data-testid={testId}
        >
          {icon}
          {label}
        </Button>
        {error ? (
          <p
            className="text-destructive text-sm"
            role="alert"
            data-testid={testId ? `${testId}-error` : undefined}
          >
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={label}>
      <Button
        type="button"
        variant={variant}
        disabled={pending}
        data-testid={testId ? `${testId}-confirm` : undefined}
        onClick={() =>
          startTransition(async () => {
            const err = await onConfirm();
            if (err) {
              setError(err);
              setAsking(false);
            }
          })
        }
      >
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : icon}
        {confirmLabel}
      </Button>
      <Button type="button" variant="ghost" disabled={pending} onClick={() => setAsking(false)}>
        {messages.common.cancel}
      </Button>
    </div>
  );
}
