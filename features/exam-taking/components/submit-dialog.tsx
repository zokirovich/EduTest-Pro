"use client";

import { Loader2, Send, TriangleAlert } from "lucide-react";
import { useEffect, useRef } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { messages, t } from "@/lib/i18n";

const m = messages.examRoom;

/**
 * Tasdiqlash oynasi — brauzerning o'z <dialog> elementi (fokus ichida qoladi, Esc yopadi,
 * ekran o'quvchisi modal deb biladi). confirm() ishlatilmaydi.
 */
export function SubmitDialog({
  open,
  unanswered,
  flagged,
  submitting,
  error,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  unanswered: number;
  flagged: number;
  submitting: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="submit-title"
      data-testid="submit-dialog"
      onCancel={(e) => {
        e.preventDefault();
        if (!submitting) onCancel();
      }}
      className="bg-card text-card-foreground m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border p-0 shadow-xl backdrop:bg-black/50"
    >
      <div className="flex flex-col gap-4 p-6">
        <h2 id="submit-title" className="text-lg font-semibold">
          {m.confirmTitle}
        </h2>
        <p
          data-testid="submit-unanswered"
          className={unanswered > 0 ? "text-warning font-medium" : undefined}
        >
          {unanswered > 0
            ? t("examRoom.confirmUnanswered", { n: unanswered })
            : m.confirmAllAnswered}
        </p>
        {flagged > 0 ? (
          <p className="text-sm">{t("examRoom.confirmFlagged", { n: flagged })}</p>
        ) : null}
        <p className="text-muted-foreground flex gap-2 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {m.confirmWarning}
        </p>
        {error ? (
          <Alert variant="destructive" data-testid="submit-error">
            {error}
          </Alert>
        ) : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            className="h-11"
            onClick={onCancel}
            disabled={submitting}
          >
            {m.cancel}
          </Button>
          <Button
            type="button"
            className="h-11"
            onClick={onConfirm}
            disabled={submitting}
            data-testid="submit-confirm"
          >
            {submitting ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />}
            {submitting ? m.submitting : m.confirmSubmit}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
