"use client";

import { CheckCircle2, Loader2, Save } from "lucide-react";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";

import { FormField } from "@/components/form-field";
import { SelectField } from "@/components/select-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { messages } from "@/lib/i18n";
import { submitWithoutReset } from "@/lib/submit-without-reset";
import { useHydrated } from "@/lib/use-hydrated";

import { updateStudentFormAction, type UpdateStudentState } from "../actions";

const sm = messages.students;

export function EditStudentForm({
  student,
  classes,
}: {
  student: {
    id: string;
    login: string;
    lastName: string;
    firstName: string;
    classId: string | null;
  };
  classes: { id: string; name: string; academicYear: string }[];
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState<UpdateStudentState, FormData>(
    updateStudentFormAction,
    null,
  );
  const hydrated = useHydrated();
  const [values, setValues] = useState({
    lastName: student.lastName,
    firstName: student.firstName,
    classId: student.classId ?? "",
  });
  const set = (k: keyof typeof values) => (e: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [k]: e.target.value }));

  useEffect(() => {
    if (state?.ok) router.refresh();
  }, [state, router]);

  const errors = state && !state.ok ? state.error : null;
  const fe = errors?.fieldErrors ?? {};

  return (
    <form
      onSubmit={submitWithoutReset(formAction)}
      className="flex flex-col gap-4"
      noValidate
      data-testid="edit-student-form"
      data-ready={hydrated ? "true" : "false"}
    >
      <fieldset disabled={!hydrated} className="contents">
        {errors ? <Alert variant="destructive">{errors.message}</Alert> : null}
        {state?.ok ? (
          <Alert variant="success" className="flex items-center gap-2" data-testid="student-saved">
            <CheckCircle2 className="text-success size-4" aria-hidden />
            {sm.saved}
          </Alert>
        ) : null}
        <input type="hidden" name="studentId" value={student.id} />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            name="lastName"
            label={sm.lastName}
            value={values.lastName}
            onChange={set("lastName")}
            maxLength={100}
            required
            errors={fe.lastName}
          />
          <FormField
            name="firstName"
            label={sm.firstName}
            value={values.firstName}
            onChange={set("firstName")}
            maxLength={100}
            required
            errors={fe.firstName}
          />
        </div>
        <FormField
          name="loginReadonly"
          label={sm.login}
          value={student.login}
          readOnly
          disabled
          hint={sm.loginReadonlyHint}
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
          <Button type="submit" disabled={pending} data-testid="student-save">
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />}
            {pending ? messages.common.saving : messages.common.save}
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
