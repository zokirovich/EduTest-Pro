"use client";

import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LOGIN_RE, normalizeLogin } from "@/lib/auth/identifier";
import { messages } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { checkLoginAction } from "../actions";

const sm = messages.students;

type Status = "idle" | "checking" | "available" | "taken" | "invalid";

/**
 * Login maydoni: yozish to'xtagach (400 ms) serverda bandligi tekshiriladi.
 * Bu faqat qulaylik uchun — yakuniy tekshiruv baribir saqlashda serverda (va bazadagi
 * UNIQUE cheklovida) bajariladi.
 */
export function LoginInput({
  value,
  onChange,
  errors,
}: {
  value: string;
  onChange: (v: string) => void;
  errors?: string[];
}) {
  const [status, setStatus] = useState<Status>("idle");
  const seq = useRef(0);

  useEffect(() => {
    const login = normalizeLogin(value);
    if (!login) {
      setStatus("idle");
      return;
    }
    if (!LOGIN_RE.test(login)) {
      setStatus("invalid");
      return;
    }
    setStatus("checking");
    const id = ++seq.current;
    const timer = setTimeout(async () => {
      const res = await checkLoginAction(login);
      if (id !== seq.current) return; // eskirgan javob
      setStatus(res.ok ? res.data.status : "idle");
    }, 400);
    return () => clearTimeout(timer);
  }, [value]);

  const hasError = Boolean(errors?.length) || status === "taken";
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor="f-login">{sm.login}</Label>
      <Input
        id="f-login"
        name="login"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={32}
        required
        aria-invalid={hasError ? true : undefined}
        aria-describedby="f-login-status"
      />
      <p
        id="f-login-status"
        aria-live="polite"
        data-testid="login-status"
        data-status={status}
        className={cn(
          "flex min-h-4 items-center gap-1 text-xs",
          status === "available" && "text-success",
          (status === "taken" || status === "invalid" || errors?.length) && "text-destructive",
          (status === "idle" || status === "checking") &&
            !errors?.length &&
            "text-muted-foreground",
        )}
      >
        {errors?.length ? (
          errors.join(" ")
        ) : status === "checking" ? (
          <>
            <Loader2 className="size-3 animate-spin" aria-hidden />
            {sm.loginChecking}
          </>
        ) : status === "available" ? (
          <>
            <CheckCircle2 className="size-3" aria-hidden />
            {sm.loginAvailable}
          </>
        ) : status === "taken" ? (
          <>
            <XCircle className="size-3" aria-hidden />
            {sm.loginTaken}
          </>
        ) : (
          sm.loginHint
        )}
      </p>
    </div>
  );
}
