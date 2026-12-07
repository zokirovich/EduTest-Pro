"use client";

import { CheckCircle2, Loader2, UserPlus } from "lucide-react";
import Link from "next/link";
import { useActionState, useState } from "react";

import { FormField } from "@/components/form-field";
import { SelectField } from "@/components/select-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { messages } from "@/lib/i18n";
import { submitWithoutReset } from "@/lib/submit-without-reset";
import { useHydrated } from "@/lib/use-hydrated";

import { createStudentFormAction, type CreateStudentState } from "../actions";
import { CredentialBox } from "./credential-box";
import { LoginInput } from "./login-input";

const sm = messages.students;

type ClassOption = { id: string; name: string; academicYear: string };

function CreateForm({
  classes,
  defaultClassId,
  onReset,
}: {
  classes: ClassOption[];
  defaultClassId: string;
  onReset: () => void;
}) {
  const [state, formAction, pending] = useActionState<CreateStudentState, FormData>(
    createStudentFormAction,
    null,
  );
  const hydrated = useHydrated();
  const [values, setValues] = useState({
    lastName: "",
    firstName: "",
    login: "",
    classId: defaultClassId,
  });

  if (state?.ok) {
    const s = state.data;
    return (
      <Alert variant="success" className="flex flex-col gap-3" data-testid="created-student">
        <p className="flex items-center gap-2 font-semibold">
          <CheckCircle2 className="text-success size-4" aria-hidden />
          {sm.createdTitle}: {s.fullName} ({s.className})
        </p>
        <p className="text-muted-foreground text-xs">{sm.createdText}</p>
        <CredentialBox orgSlug={s.orgSlug} login={s.login} password={s.tempPassword} />
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={onReset}>
            <UserPlus aria-hidden />
            {sm.addAnother}
          </Button>
          <Button asChild variant="ghost">
            <Link href="/teacher/students">{sm.toList}</Link>
          </Button>
        </div>
      </Alert>
    );
  }

  const errors = state && !state.ok ? state.error : null;
  const fe = errors?.fieldErrors ?? {};
  const set = (k: keyof typeof values) => (e: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [k]: e.target.value }));

  return (
    <form
      onSubmit={submitWithoutReset(formAction)}
      className="flex flex-col gap-4"
      noValidate
      data-testid="student-form"
      data-ready={hydrated ? "true" : "false"}
    >
      <fieldset disabled={!hydrated} className="contents">
        {errors ? <Alert variant="destructive">{errors.message}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            name="lastName"
            label={sm.lastName}
            value={values.lastName}
            onChange={set("lastName")}
            autoComplete="off"
            maxLength={100}
            required
            autoFocus
            errors={fe.lastName}
          />
          <FormField
            name="firstName"
            label={sm.firstName}
            value={values.firstName}
            onChange={set("firstName")}
            autoComplete="off"
            maxLength={100}
            required
            errors={fe.firstName}
          />
        </div>
        <LoginInput
          value={values.login}
          onChange={(login) => setValues((v) => ({ ...v, login }))}
          errors={fe.login}
        />
        <SelectField
          name="classId"
          label={sm.class}
          value={values.classId}
          onChange={set("classId")}
          required
          errors={fe.classId}
        >
          <option value="">{sm.selectClass}</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.academicYear})
            </option>
          ))}
        </SelectField>
        <div>
          <Button type="submit" disabled={pending} data-testid="student-submit">
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <UserPlus aria-hidden />}
            {pending ? sm.creating : sm.create}
          </Button>
        </div>
      </fieldset>
    </form>
  );
}

/** "Yana qo'shish" bosilganda forma butunlay yangilanadi (key orqali). */
export function CreateStudentForm({
  classes,
  defaultClassId,
}: {
  classes: ClassOption[];
  defaultClassId: string;
}) {
  const [round, setRound] = useState(0);
  return (
    <CreateForm
      key={round}
      classes={classes}
      defaultClassId={defaultClassId}
      onReset={() => setRound((r) => r + 1)}
    />
  );
}
