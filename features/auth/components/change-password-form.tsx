"use client";

import { KeyRound, Loader2 } from "lucide-react";
import { useActionState } from "react";

import { FormField } from "@/components/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { messages } from "@/lib/i18n";

import { changePasswordFormAction, type ChangePasswordState } from "../actions";

const m = messages.auth;

export function ChangePasswordForm({ username }: { username: string }) {
  const [state, formAction, pending] = useActionState<ChangePasswordState, FormData>(
    changePasswordFormAction,
    null,
  );
  const errors = state && !state.ok ? state.error : null;
  const fe = errors?.fieldErrors ?? {};

  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      {errors ? <Alert variant="destructive">{errors.message}</Alert> : null}
      {/* Parol menejerlari qaysi akkaunt uchun saqlashni bilishi uchun */}
      <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />

      <FormField
        name="currentPassword"
        type="password"
        label={m.currentPasswordLabel}
        autoComplete="current-password"
        required
        errors={fe.currentPassword}
      />
      <FormField
        name="newPassword"
        type="password"
        label={m.newPasswordOnlyLabel}
        hint={m.passwordHint}
        autoComplete="new-password"
        required
        errors={fe.newPassword}
      />
      <FormField
        name="newPasswordConfirm"
        type="password"
        label={m.newPasswordConfirmLabel}
        autoComplete="new-password"
        required
        errors={fe.newPasswordConfirm}
      />
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <KeyRound aria-hidden />}
        {m.submitChange}
      </Button>
    </form>
  );
}
