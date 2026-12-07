"use client";

import { Loader2, Save } from "lucide-react";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";

import { FormField } from "@/components/form-field";
import { SelectField } from "@/components/select-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { messages } from "@/lib/i18n";
import { submitWithoutReset } from "@/lib/submit-without-reset";
import { useHydrated } from "@/lib/use-hydrated";

import { createClassFormAction, updateClassFormAction, type ClassFormState } from "../actions";

const m = messages.classes;

export type ClassFormValues = {
  name: string;
  grade: string;
  academicYear: string;
  teacherId: string;
};

export function ClassForm({
  classId,
  initial,
  staff,
}: {
  /** Berilsa — tahrirlash, aks holda yangi sinf. */
  classId?: string;
  initial: ClassFormValues;
  staff: { id: string; fullName: string }[];
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState<ClassFormState, FormData>(
    classId ? updateClassFormAction : createClassFormAction,
    null,
  );
  // Boshqariladigan qiymatlar: xato bo'lsa ham kiritilganlar o'chib ketmaydi.
  const hydrated = useHydrated();
  const [values, setValues] = useState(initial);
  const set = (k: keyof ClassFormValues) => (e: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [k]: e.target.value }));

  useEffect(() => {
    if (state?.ok) {
      router.push(`/teacher/classes?saved=${classId ? "updated" : "created"}`);
      router.refresh();
    }
  }, [state, router, classId]);

  const errors = state && !state.ok ? state.error : null;
  const fe = errors?.fieldErrors ?? {};

  return (
    <form
      onSubmit={submitWithoutReset(formAction)}
      className="flex flex-col gap-4"
      noValidate
      data-testid="class-form"
      data-ready={hydrated ? "true" : "false"}
    >
      <fieldset disabled={!hydrated} className="contents">
        {errors ? <Alert variant="destructive">{errors.message}</Alert> : null}
        {classId ? <input type="hidden" name="classId" value={classId} /> : null}

        <FormField
          name="name"
          label={m.name}
          hint={m.nameHint}
          value={values.name}
          onChange={set("name")}
          maxLength={50}
          required
          autoFocus={!classId}
          errors={fe.name}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            name="grade"
            type="number"
            inputMode="numeric"
            min={1}
            max={12}
            label={`${m.grade} (${messages.common.optional})`}
            value={values.grade}
            onChange={set("grade")}
            errors={fe.grade}
          />
          <FormField
            name="academicYear"
            label={m.academicYear}
            hint={m.academicYearHint}
            value={values.academicYear}
            onChange={set("academicYear")}
            pattern="\d{4}-\d{4}"
            required
            errors={fe.academicYear}
          />
        </div>
        <SelectField
          name="teacherId"
          label={m.teacher}
          value={values.teacherId}
          onChange={set("teacherId")}
          errors={fe.teacherId}
        >
          <option value="">{m.noTeacher}</option>
          {staff.map((s) => (
            <option key={s.id} value={s.id}>
              {s.fullName}
            </option>
          ))}
        </SelectField>

        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending} data-testid="class-submit">
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />}
            {pending ? messages.common.saving : messages.common.save}
          </Button>
          <Button type="button" variant="ghost" onClick={() => router.push("/teacher/classes")}>
            {messages.common.cancel}
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
