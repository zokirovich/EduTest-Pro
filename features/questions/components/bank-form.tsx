"use client";

import { Loader2, Save, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";

import { ConfirmButton } from "@/components/confirm-button";
import { FormField } from "@/components/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { messages } from "@/lib/i18n";

import {
  createBankFormAction,
  deleteBankAction,
  updateBankFormAction,
  type BankFormState,
} from "../actions";

const bm = messages.banks;

export function BankForm({
  bank,
}: {
  bank?: { id: string; title: string; subject: string | null; description: string | null };
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState<BankFormState, FormData>(
    bank ? updateBankFormAction : createBankFormAction,
    null,
  );
  const [v, setV] = useState({
    title: bank?.title ?? "",
    subject: bank?.subject ?? "",
    description: bank?.description ?? "",
  });

  useEffect(() => {
    if (state?.ok) {
      router.push(`/teacher/banks/${state.data.id}?saved=${bank ? "updated" : "created"}`);
      router.refresh();
    }
  }, [state, router, bank]);

  const err = state && !state.ok ? state.error : null;
  const fe = err?.fieldErrors ?? {};

  return (
    <form action={action} className="flex flex-col gap-4" noValidate data-testid="bank-form">
      {err ? <Alert variant="destructive">{err.message}</Alert> : null}
      {bank ? <input type="hidden" name="bankId" value={bank.id} /> : null}
      <FormField
        name="title"
        label={bm.name}
        hint={bm.nameHint}
        value={v.title}
        onChange={(e) => setV({ ...v, title: e.target.value })}
        maxLength={200}
        required
        autoFocus={!bank}
        errors={fe.title}
      />
      <FormField
        name="subject"
        label={bm.subject}
        hint={bm.subjectHint}
        value={v.subject}
        onChange={(e) => setV({ ...v, subject: e.target.value })}
        maxLength={100}
        errors={fe.subject}
      />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="f-description">{`${bm.description} (${messages.common.optional})`}</Label>
        <textarea
          id="f-description"
          name="description"
          rows={3}
          maxLength={2000}
          value={v.description}
          onChange={(e) => setV({ ...v, description: e.target.value })}
          className="border-input bg-card focus-visible:border-ring focus-visible:ring-ring/50 w-full rounded-md border px-3 py-2 text-base shadow-xs outline-none focus-visible:ring-[3px] md:text-sm"
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending} data-testid="bank-submit">
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />}
          {pending ? messages.common.saving : messages.common.save}
        </Button>
        <Button type="button" variant="ghost" onClick={() => router.back()}>
          {messages.common.cancel}
        </Button>
      </div>
    </form>
  );
}

export function DeleteBankButton({ bankId }: { bankId: string }) {
  const router = useRouter();
  return (
    <ConfirmButton
      label={messages.common.delete}
      icon={<Trash2 aria-hidden />}
      testId="bank-delete"
      onConfirm={async () => {
        const res = await deleteBankAction({ bankId });
        if (!res.ok) return res.error.message;
        router.push("/teacher/banks?saved=deleted");
        router.refresh();
        return null;
      }}
    />
  );
}
