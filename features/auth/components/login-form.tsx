"use client";

import { Loader2, LogIn } from "lucide-react";
import Link from "next/link";
import { useActionState, useEffect, useState } from "react";

import { FormField } from "@/components/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { messages } from "@/lib/i18n";

import { loginFormAction, type LoginState } from "../actions";

const m = messages.auth;
const ORG_STORAGE_KEY = "edutest:org";

export function LoginForm({ next, defaultOrg }: { next?: string; defaultOrg?: string }) {
  const [state, formAction, pending] = useActionState<LoginState, FormData>(loginFormAction, null);
  // Login va kod boshqariladigan (controlled): xato javobdan keyin forma tozalanib ketmaydi.
  const [identifier, setIdentifier] = useState("");
  const [orgSlug, setOrgSlug] = useState(defaultOrg ?? "");

  // Maktab kodini eslab qolish (faqat qulaylik; maxfiy emas).
  useEffect(() => {
    if (defaultOrg) return;
    try {
      const saved = window.localStorage.getItem(ORG_STORAGE_KEY);
      if (saved) setOrgSlug((current) => current || saved);
    } catch {
      /* localStorage mavjud emas */
    }
  }, [defaultOrg]);

  const errors = state && !state.ok ? state.error : null;
  const fieldErrors = errors?.fieldErrors ?? {};

  return (
    <form
      action={formAction}
      onSubmit={() => {
        try {
          const v = orgSlug.trim().toLowerCase();
          if (v) window.localStorage.setItem(ORG_STORAGE_KEY, v);
        } catch {
          /* e'tiborsiz */
        }
      }}
      className="flex flex-col gap-4"
      noValidate
    >
      {errors ? (
        <Alert variant="destructive" data-testid="login-error">
          {errors.message}
        </Alert>
      ) : null}

      <FormField
        name="identifier"
        label={m.identifierLabel}
        placeholder={m.identifierPlaceholder}
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        required
        value={identifier}
        onChange={(e) => setIdentifier(e.target.value)}
        errors={fieldErrors.identifier}
      />
      <FormField
        name="orgSlug"
        label={m.orgSlugLabel}
        placeholder={m.orgSlugPlaceholder}
        hint={m.orgSlugHint}
        value={orgSlug}
        onChange={(e) => setOrgSlug(e.target.value)}
        autoCapitalize="none"
        spellCheck={false}
        errors={fieldErrors.orgSlug}
      />
      <FormField
        name="password"
        type="password"
        label={m.passwordLabel}
        autoComplete="current-password"
        required
        errors={fieldErrors.password}
      />
      {next ? <input type="hidden" name="next" value={next} /> : null}

      <Button type="submit" size="lg" disabled={pending} className="mt-1">
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <LogIn aria-hidden />}
        {pending ? m.submitting : m.submitLogin}
      </Button>

      <details className="bg-muted/40 rounded-lg border px-4 py-3 text-sm">
        <summary className="cursor-pointer font-medium">{m.forgotTitle}</summary>
        <div className="text-muted-foreground mt-2 flex flex-col gap-2">
          <p>{m.forgotStudent}</p>
          <p>{m.forgotTeacher}</p>
        </div>
      </details>

      <p className="text-muted-foreground text-center text-sm">
        {m.noAccount}{" "}
        <Link
          href="/register"
          className="text-primary font-medium underline-offset-4 hover:underline"
        >
          {m.toRegister}
        </Link>
      </p>
    </form>
  );
}
