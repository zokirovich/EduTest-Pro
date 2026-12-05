"use client";

import { Loader2, UserPlus } from "lucide-react";
import Link from "next/link";
import { useActionState, useState } from "react";

import { FormField } from "@/components/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { loginFromEmail, slugify } from "@/lib/auth/identifier";
import { messages } from "@/lib/i18n";

import { registerFormAction, type RegisterState } from "../actions";

const m = messages.auth;

export function RegisterForm() {
  const [state, formAction, pending] = useActionState<RegisterState, FormData>(
    registerFormAction,
    null,
  );

  // Kod va login avtomatik taklif qilinadi, foydalanuvchi o'zgartirsa — uning qiymati qoladi.
  const [orgSlug, setOrgSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [login, setLogin] = useState("");
  const [loginTouched, setLoginTouched] = useState(false);

  const errors = state && !state.ok ? state.error : null;
  const fe = errors?.fieldErrors ?? {};

  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      {errors ? <Alert variant="destructive">{errors.message}</Alert> : null}

      <FormField
        name="fullName"
        label={m.fullNameLabel}
        autoComplete="name"
        required
        errors={fe.fullName}
      />
      <FormField
        name="email"
        type="email"
        label={m.emailLabel}
        autoComplete="email"
        required
        errors={fe.email}
        onChange={(e) => {
          if (!loginTouched) setLogin(loginFromEmail(e.target.value));
        }}
      />
      <FormField
        name="orgName"
        label={m.orgNameLabel}
        placeholder={m.orgNamePlaceholder}
        autoComplete="organization"
        required
        errors={fe.orgName}
        onChange={(e) => {
          if (!slugTouched) setOrgSlug(slugify(e.target.value));
        }}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          name="orgSlug"
          label={m.orgSlugLabel}
          hint={m.orgSlugRegisterHint}
          value={orgSlug}
          autoCapitalize="none"
          spellCheck={false}
          required
          errors={fe.orgSlug}
          onChange={(e) => {
            setSlugTouched(true);
            setOrgSlug(e.target.value.toLowerCase());
          }}
        />
        <FormField
          name="login"
          label={m.loginLabel}
          hint={m.loginHint}
          value={login}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          errors={fe.login}
          onChange={(e) => {
            setLoginTouched(true);
            setLogin(e.target.value.toLowerCase());
          }}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          name="password"
          type="password"
          label={m.newPasswordLabel}
          hint={m.passwordHint}
          autoComplete="new-password"
          required
          errors={fe.password}
        />
        <FormField
          name="passwordConfirm"
          type="password"
          label={m.passwordConfirmLabel}
          autoComplete="new-password"
          required
          errors={fe.passwordConfirm}
        />
      </div>

      <Button type="submit" size="lg" disabled={pending} className="mt-1">
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <UserPlus aria-hidden />}
        {m.submitRegister}
      </Button>

      <p className="text-muted-foreground text-center text-sm">
        {m.haveAccount}{" "}
        <Link href="/login" className="text-primary font-medium underline-offset-4 hover:underline">
          {m.toLogin}
        </Link>
      </p>
    </form>
  );
}
