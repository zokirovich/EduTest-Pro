"use client";

import { Check, Copy, KeyRound, Loader2 } from "lucide-react";
import { useState, useTransition } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { messages } from "@/lib/i18n";

import { resetStudentPasswordAction, type ResetStudentPasswordState } from "../actions";

const m = messages.teacher;

export function ResetPasswordButton({
  studentId,
  studentName,
}: {
  studentId: string;
  studentName: string;
}) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<ResetStudentPasswordState | null>(null);
  const [copied, setCopied] = useState(false);

  function onReset() {
    if (!window.confirm(m.resetConfirm.replace("{name}", studentName))) return;
    setCopied(false);
    startTransition(async () => {
      setResult(await resetStudentPasswordAction({ studentId }));
    });
  }

  if (result?.ok) {
    const { login, orgSlug, tempPassword } = result.data;
    const text = `${messages.auth.orgSlugLabel}: ${orgSlug}\n${m.colLogin}: ${login}\n${messages.auth.passwordLabel}: ${tempPassword}`;
    return (
      <Alert variant="success" className="flex flex-col gap-2" data-testid="temp-password">
        <p className="font-medium">{m.tempPasswordTitle}</p>
        <p className="text-muted-foreground text-xs">{m.tempPasswordText}</p>
        <pre className="bg-muted rounded px-3 py-2 font-mono text-sm whitespace-pre-wrap select-all">
          {text}
        </pre>
        <div className="flex gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(text);
                setCopied(true);
              } catch {
                /* clipboard ruxsati yo'q — matn baribir belgilanadigan */
              }
            }}
          >
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
            {copied ? m.copied : m.copy}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setResult(null)}>
            {m.close}
          </Button>
        </div>
      </Alert>
    );
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <Button type="button" size="sm" variant="outline" onClick={onReset} disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <KeyRound aria-hidden />}
        {pending ? m.resetting : m.resetPassword}
      </Button>
      {result && !result.ok ? (
        <p className="text-destructive text-xs">{result.error.message}</p>
      ) : null}
    </div>
  );
}
