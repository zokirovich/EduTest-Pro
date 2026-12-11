"use client";

import { TriangleAlert, Info, Loader2, Lock, Save } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";

import { FormField } from "@/components/form-field";
import { SelectField } from "@/components/select-field";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ActionFailure } from "@/lib/actions/errors";
import { messages, t } from "@/lib/i18n";
import { isoToTashkentInput } from "@/lib/time";
import { useHydrated } from "@/lib/use-hydrated";

import { saveExamAction } from "../actions";
import { repetitionEstimate } from "../estimate";
import {
  ANSWERS_VISIBILITY,
  RESULT_VISIBILITY,
  type AnswersVisibility,
  type ResultVisibility,
} from "../schemas";
import type { ExamDetail, ExamFormOptions } from "../server/queries";

const em = messages.exams;
const nf = new Intl.NumberFormat("uz-Latn-UZ", { maximumFractionDigits: 2 });

type FormValue = {
  title: string;
  description: string;
  subjectId: string;
  bankId: string;
  questionCount: string;
  questionPoints: string;
  durationMinutes: string;
  startAt: string;
  endAt: string;
  maxAttempts: string;
  passPercent: string;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  antiCheat: boolean;
  resultVisibility: ResultVisibility;
  answersVisibility: AnswersVisibility;
  classIds: string[];
  studentIds: string[];
};

function initialValue(exam: ExamDetail | null | undefined): FormValue {
  return {
    title: exam?.title ?? "",
    description: exam?.description ?? "",
    subjectId: exam?.subjectId ?? "",
    bankId: exam?.bankId ?? "",
    questionCount: String(exam?.questionCount ?? 20),
    questionPoints: String(exam?.questionPoints ?? 1),
    durationMinutes: String(exam?.durationMinutes ?? 40),
    startAt: exam?.startAt ? isoToTashkentInput(exam.startAt) : "",
    endAt: exam?.endAt ? isoToTashkentInput(exam.endAt) : "",
    maxAttempts: String(exam?.maxAttempts ?? 1),
    passPercent: String(exam?.passPercent ?? 0),
    shuffleQuestions: exam?.shuffleQuestions ?? true,
    shuffleOptions: exam?.shuffleOptions ?? true,
    antiCheat: exam?.antiCheat ?? false,
    resultVisibility: exam?.resultVisibility ?? "full",
    answersVisibility: exam?.answersVisibility ?? "never",
    classIds: exam?.classes.map((c) => c.id) ?? [],
    studentIds: exam?.students.map((s) => s.id) ?? [],
  };
}

const textareaClass =
  "w-full rounded-md border border-input bg-card px-3 py-2 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 md:text-sm disabled:opacity-50";

export function ExamForm({
  exam,
  options,
}: {
  exam?: ExamDetail | null;
  options: ExamFormOptions;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [v, setV] = useState<FormValue>(() => initialValue(exam));
  const [failure, setFailure] = useState<ActionFailure["error"] | null>(null);
  const [pending, startTransition] = useTransition();
  const [studentFilter, setStudentFilter] = useState("");

  // Boshlangan imtihon: muhim sozlamalar va mavjud biriktirishlar qulflanadi (bazada ham trigger bor).
  const locked = exam?.status === "active";
  const lockedClasses = useMemo(
    () => new Set(locked ? (exam?.classes.map((c) => c.id) ?? []) : []),
    [locked, exam],
  );
  const lockedStudents = useMemo(
    () => new Set(locked ? (exam?.students.map((s) => s.id) ?? []) : []),
    [locked, exam],
  );
  const minEnd = locked && exam?.endAt ? isoToTashkentInput(exam.endAt) : undefined;

  const set = <K extends keyof FormValue>(key: K, value: FormValue[K]) =>
    setV((prev) => ({ ...prev, [key]: value }));
  const toggle = (key: "classIds" | "studentIds", id: string) =>
    setV((prev) => ({
      ...prev,
      [key]: prev[key].includes(id) ? prev[key].filter((x) => x !== id) : [...prev[key], id],
    }));

  const bank = options.banks.find((b) => b.id === v.bankId);
  const count = Number(v.questionCount);
  const points = Number(v.questionPoints);
  const shortage =
    bank && Number.isInteger(count) && count > bank.available
      ? t("exams.bankShort", { available: bank.available, required: count })
      : null;
  const total =
    Number.isFinite(count) && Number.isFinite(points) && count > 0 && points > 0
      ? count * points
      : null;

  const assigned = useMemo(() => {
    const ids = new Set(v.studentIds);
    for (const c of options.classes)
      if (v.classIds.includes(c.id)) for (const s of c.studentIds) ids.add(s);
    return ids.size;
  }, [v.classIds, v.studentIds, options.classes]);

  const estimate = bank
    ? repetitionEstimate({ students: assigned, perStudent: count, bankSize: bank.available })
    : null;

  const filteredStudents = useMemo(() => {
    const q = studentFilter.trim().toLowerCase();
    const list = q
      ? options.students.filter(
          (s) => s.fullName.toLowerCase().includes(q) || s.login.toLowerCase().includes(q),
        )
      : options.students;
    return list.slice(0, 200);
  }, [studentFilter, options.students]);

  const fe = failure?.fieldErrors ?? {};

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setFailure(null);
    startTransition(async () => {
      const res = await saveExamAction({
        examId: exam?.id ?? null,
        title: v.title,
        description: v.description,
        subjectId: v.subjectId,
        bankId: v.bankId,
        questionCount: v.questionCount,
        questionPoints: v.questionPoints,
        durationMinutes: v.durationMinutes,
        startAt: v.startAt,
        endAt: v.endAt,
        maxAttempts: v.maxAttempts,
        passPercent: v.passPercent,
        shuffleQuestions: v.shuffleQuestions,
        shuffleOptions: v.shuffleOptions,
        antiCheat: v.antiCheat,
        resultVisibility: v.resultVisibility,
        answersVisibility: v.answersVisibility,
        classIds: v.classIds,
        studentIds: v.studentIds,
      });
      if (!res.ok) {
        setFailure(res.error);
        return;
      }
      router.push(`/teacher/exams/${res.data.id}?saved=${res.data.created ? "created" : "saved"}`);
      router.refresh();
    });
  }

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-6"
      noValidate
      data-testid="exam-form"
      data-ready={hydrated ? "true" : "false"}
    >
      <fieldset disabled={!hydrated} className="contents">
        {failure ? (
          <Alert variant="destructive" data-testid="exam-form-error">
            {failure.message}
          </Alert>
        ) : null}
        {locked ? (
          <Alert variant="warning" className="flex gap-2" data-testid="exam-locked">
            <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{em.lockedNotice}</span>
          </Alert>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{em.sectionMain}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <FormField
                name="title"
                label={em.name}
                hint={em.nameHint}
                value={v.title}
                onChange={(e) => set("title", e.target.value)}
                maxLength={200}
                required
                autoFocus={!exam}
                errors={fe.title}
              />
            </div>
            <SelectField
              name="subjectId"
              label={em.subject}
              value={v.subjectId}
              onChange={(e) => set("subjectId", e.target.value)}
              errors={fe.subjectId}
            >
              <option value="">{em.noSubject}</option>
              {options.subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </SelectField>
            <SelectField
              name="bankId"
              label={em.bank}
              value={v.bankId}
              disabled={locked}
              onChange={(e) => {
                const next = options.banks.find((b) => b.id === e.target.value);
                setV((prev) => ({
                  ...prev,
                  bankId: e.target.value,
                  subjectId: prev.subjectId || next?.subjectId || "",
                }));
              }}
              errors={fe.bankId}
            >
              <option value="">{em.chooseBank}</option>
              {options.banks.map((b) => (
                <option key={b.id} value={b.id}>
                  {t("exams.bankOption", { title: b.title, n: b.available })}
                </option>
              ))}
            </SelectField>
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="f-description">{`${em.description} (${messages.common.optional})`}</Label>
              <textarea
                id="f-description"
                rows={2}
                maxLength={2000}
                value={v.description}
                onChange={(e) => set("description", e.target.value)}
                className={textareaClass}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{em.sectionQuestions}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-3">
            <FormField
              name="questionCount"
              type="number"
              min={1}
              max={500}
              label={em.questionCount}
              value={v.questionCount}
              disabled={locked}
              onChange={(e) => set("questionCount", e.target.value)}
              errors={shortage ? [shortage] : fe.questionCount}
            />
            <FormField
              name="questionPoints"
              type="number"
              min={0.01}
              max={100}
              step={0.01}
              label={em.questionPoints}
              value={v.questionPoints}
              disabled={locked}
              onChange={(e) => set("questionPoints", e.target.value)}
              errors={fe.questionPoints}
            />
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="f-total">{em.totalPoints}</Label>
              <Input
                id="f-total"
                readOnly
                value={total === null ? "—" : nf.format(total)}
                data-testid="exam-total"
                tabIndex={-1}
              />
            </div>
            <label className="flex items-start gap-2 text-sm sm:col-span-3">
              <input
                type="checkbox"
                className="mt-0.5 size-4"
                checked={v.shuffleQuestions}
                disabled={locked}
                onChange={(e) => set("shuffleQuestions", e.target.checked)}
              />
              {em.shuffleQuestions}
            </label>
            <label className="flex items-start gap-2 text-sm sm:col-span-3">
              <input
                type="checkbox"
                className="mt-0.5 size-4"
                checked={v.shuffleOptions}
                disabled={locked}
                onChange={(e) => set("shuffleOptions", e.target.checked)}
              />
              {em.shuffleOptions}
            </label>
            <label className="flex items-start gap-2 text-sm sm:col-span-3">
              <input
                type="checkbox"
                className="mt-0.5 size-4"
                checked={v.antiCheat}
                onChange={(e) => set("antiCheat", e.target.checked)}
                data-testid="exam-anti-cheat"
              />
              <span>
                {em.antiCheat}
                <span className="text-muted-foreground block text-xs">{em.antiCheatHint}</span>
              </span>
            </label>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{em.sectionTime}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <FormField
              name="startAt"
              type="datetime-local"
              label={`${em.startAt} (${em.timeZoneHint})`}
              value={v.startAt}
              disabled={locked}
              onChange={(e) => set("startAt", e.target.value)}
              errors={fe.startAt}
            />
            <FormField
              name="endAt"
              type="datetime-local"
              label={`${em.endAt} (${em.timeZoneHint})`}
              hint={em.windowHint}
              min={minEnd}
              value={v.endAt}
              onChange={(e) => set("endAt", e.target.value)}
              errors={fe.endAt}
            />
            <FormField
              name="durationMinutes"
              type="number"
              min={1}
              max={600}
              label={em.duration}
              value={v.durationMinutes}
              disabled={locked}
              onChange={(e) => set("durationMinutes", e.target.value)}
              errors={fe.durationMinutes}
            />
            <FormField
              name="maxAttempts"
              type="number"
              min={1}
              max={10}
              label={em.maxAttempts}
              value={v.maxAttempts}
              disabled={locked}
              onChange={(e) => set("maxAttempts", e.target.value)}
              errors={fe.maxAttempts}
            />
            <FormField
              name="passPercent"
              type="number"
              min={0}
              max={100}
              label={em.passPercent}
              value={v.passPercent}
              disabled={locked}
              onChange={(e) => set("passPercent", e.target.value)}
              errors={fe.passPercent}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{em.sectionVisibility}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <SelectField
              name="resultVisibility"
              label={em.resultVisibility}
              value={v.resultVisibility}
              onChange={(e) => set("resultVisibility", e.target.value as ResultVisibility)}
            >
              {RESULT_VISIBILITY.map((o) => (
                <option key={o} value={o}>
                  {em.resultVisibilityOptions[o]}
                </option>
              ))}
            </SelectField>
            <SelectField
              name="answersVisibility"
              label={em.answersVisibility}
              hint={em.answersHint}
              value={v.answersVisibility}
              onChange={(e) => set("answersVisibility", e.target.value as AnswersVisibility)}
            >
              {ANSWERS_VISIBILITY.map((o) => (
                <option key={o} value={o}>
                  {em.answersVisibilityOptions[o]}
                </option>
              ))}
            </SelectField>
            {Number(v.maxAttempts) > 1 && v.resultVisibility === "full" ? (
              <Alert
                variant="warning"
                className="sm:col-span-2"
                data-testid="multi-attempt-warning"
              >
                {em.multiAttemptWarning}
              </Alert>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{em.sectionAssign}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">{em.classes}</legend>
              {options.classes.length === 0 ? (
                <p className="text-muted-foreground text-sm">{em.noClasses}</p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-3">
                  {options.classes.map((c) => (
                    <label
                      key={c.id}
                      className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm"
                    >
                      <input
                        type="checkbox"
                        className="size-4"
                        checked={v.classIds.includes(c.id)}
                        disabled={lockedClasses.has(c.id)}
                        onChange={() => toggle("classIds", c.id)}
                      />
                      {t("exams.classOption", { name: c.name, n: c.studentIds.length })}
                    </label>
                  ))}
                </div>
              )}
            </fieldset>

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">{`${em.individual} (${messages.common.optional})`}</legend>
              <p className="text-muted-foreground text-xs">{em.individualHint}</p>
              <Input
                aria-label={em.studentsFilter}
                placeholder={em.studentsFilter}
                value={studentFilter}
                onChange={(e) => setStudentFilter(e.target.value)}
                maxLength={100}
              />
              <div
                className="max-h-56 overflow-y-auto rounded-md border p-2"
                data-testid="exam-students"
              >
                {filteredStudents.map((s) => (
                  <label key={s.id} className="flex items-center gap-2 px-1 py-1 text-sm">
                    <input
                      type="checkbox"
                      className="size-4"
                      checked={v.studentIds.includes(s.id)}
                      disabled={lockedStudents.has(s.id)}
                      onChange={() => toggle("studentIds", s.id)}
                    />
                    <span>{s.fullName}</span>
                    <span className="text-muted-foreground">({s.login})</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <p className="text-sm font-medium" data-testid="exam-assigned-total">
              {t("exams.assignedTotal", { n: assigned })}
            </p>
            {estimate ? (
              <Alert
                variant={
                  estimate.level === "none"
                    ? "info"
                    : estimate.level === "high"
                      ? "warning"
                      : "default"
                }
                className="flex gap-2"
                data-testid="exam-estimate"
              >
                {estimate.level === "none" ? (
                  <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
                ) : (
                  <TriangleAlert className="text-warning mt-0.5 size-4 shrink-0" aria-hidden />
                )}
                <span className="flex flex-col gap-1">
                  <Badge
                    variant={
                      estimate.level === "none"
                        ? "success"
                        : estimate.level === "high"
                          ? "danger"
                          : "warning"
                    }
                    className="w-fit"
                    data-testid="exam-estimate-level"
                  >
                    {em.level[estimate.level]}
                  </Badge>
                  <span>
                    {estimate.level === "none"
                      ? t("exams.estimateNone", {
                          students: estimate.students,
                          per: estimate.perStudent,
                          picks: estimate.picks,
                          bank: estimate.bankSize,
                        })
                      : t("exams.estimateRepeat", {
                          students: estimate.students,
                          per: estimate.perStudent,
                          picks: estimate.picks,
                          bank: estimate.bankSize,
                          avg: nf.format(estimate.avgUses),
                          overlap: Math.round(estimate.overlap),
                          percent: Math.round(estimate.overlapPercent),
                        })}
                  </span>
                </span>
              </Alert>
            ) : null}
          </CardContent>
        </Card>

        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending || Boolean(shortage)} data-testid="exam-submit">
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />}
            {pending ? messages.common.saving : messages.common.save}
          </Button>
          <Button type="button" variant="ghost" onClick={() => router.back()}>
            {messages.common.cancel}
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
