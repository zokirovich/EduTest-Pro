"use client";

import { Loader2, Plus, Save, X } from "lucide-react";
import { useState, useTransition } from "react";

import { FormField } from "@/components/form-field";
import { SelectField } from "@/components/select-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ActionResult } from "@/lib/actions/define-action";
import { useHydrated } from "@/lib/use-hydrated";
import { messages, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import {
  DIFFICULTIES,
  MAX_OPTIONS,
  MIN_OPTIONS,
  OPTION_LETTERS,
  TRUE_FALSE_OPTIONS,
  type Difficulty,
  type QuestionPayload,
  type QuestionType,
} from "../import/types";

const qm = messages.questions;

/** Yuborilayotgan savol: to'g'ri javob tanlanmagan bo'lsa -1 (server "To'g'ri javobni belgilang" deydi). */
export type SubmittedQuestion = Omit<QuestionPayload, "correct"> & { correct: number };

export type EditorValue = {
  text: string;
  type: QuestionType;
  options: string[];
  correct: number | null;
  subject: string;
  topic: string;
  difficulty: Difficulty;
  points: string;
};

export function toEditorValue(
  p: Partial<QuestionPayload> | null,
  defaults?: Partial<EditorValue>,
): EditorValue {
  return {
    text: p?.text ?? "",
    type: p?.type ?? "mcq",
    options: p?.options?.length ? [...p.options] : ["", "", "", ""],
    correct: p?.correct ?? null,
    subject: p?.subject ?? defaults?.subject ?? "",
    topic: p?.topic ?? defaults?.topic ?? "",
    difficulty: p?.difficulty ?? defaults?.difficulty ?? "medium",
    points: String(p?.points ?? defaults?.points ?? 1),
  };
}

/**
 * Savol muharriri (qo'lda yaratish va import preview'da tahrirlash). Tekshiruv baribir serverda
 * (Zod + bazadagi question_payload_error) — bu yerda faqat qulaylik.
 */
export function QuestionEditor({
  initial,
  locked = false,
  submitLabel = messages.common.save,
  onSubmit,
  onCancel,
  testId = "question-editor",
}: {
  initial: EditorValue;
  /** Imtihonda ishlatilgan: variantlar va to'g'ri javob o'zgarmaydi. */
  locked?: boolean;
  submitLabel?: string;
  onSubmit: (q: SubmittedQuestion) => Promise<ActionResult<unknown>>;
  onCancel?: () => void;
  testId?: string;
}) {
  const hydrated = useHydrated();
  const [v, setV] = useState<EditorValue>(initial);
  const [pending, start] = useTransition();
  const [error, setError] = useState<{
    message: string;
    fields: Record<string, string[] | undefined>;
  } | null>(null);

  const setType = (type: QuestionType) =>
    setV((cur) => ({
      ...cur,
      type,
      options:
        type === "true_false"
          ? [...TRUE_FALSE_OPTIONS]
          : cur.options.length >= 2
            ? cur.options
            : ["", "", "", ""],
      correct:
        type === "true_false"
          ? cur.correct === 1
            ? 1
            : cur.correct === 0
              ? 0
              : null
          : cur.correct,
    }));

  const fe = error?.fields ?? {};
  const optionError = (i: number) => fe[`question.options.${i}`] ?? fe[`options.${i}`];

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const payload: SubmittedQuestion = {
      text: v.text,
      type: v.type,
      options: v.options,
      correct: v.correct ?? -1,
      subject: v.subject.trim() || null,
      topic: v.topic.trim() || null,
      difficulty: v.difficulty,
      points: Number(v.points.replace(",", ".")),
    };
    start(async () => {
      const res = await onSubmit(payload);
      if (!res.ok) setError({ message: res.error.message, fields: res.error.fieldErrors ?? {} });
    });
  }

  const f = (k: string) => fe[`question.${k}`] ?? fe[k];

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-4"
      noValidate
      data-testid={testId}
      data-ready={hydrated ? "true" : "false"}
    >
      <fieldset disabled={!hydrated} className="contents">
        {error ? <Alert variant="destructive">{error.message}</Alert> : null}
        {locked ? <Alert variant="warning">{qm.inUse}</Alert> : null}

        <SelectField
          name="type"
          label={qm.type}
          value={v.type}
          disabled={locked}
          onChange={(e) => setType(e.target.value as QuestionType)}
        >
          <option value="mcq">{qm.types.mcq}</option>
          <option value="true_false">{qm.types.true_false}</option>
        </SelectField>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${testId}-text`}>{qm.text}</Label>
          <textarea
            id={`${testId}-text`}
            value={v.text}
            onChange={(e) => setV({ ...v, text: e.target.value })}
            rows={3}
            maxLength={5000}
            required
            aria-invalid={f("text") ? true : undefined}
            className="border-input bg-card focus-visible:border-ring focus-visible:ring-ring/50 min-h-20 w-full rounded-md border px-3 py-2 text-base shadow-xs outline-none focus-visible:ring-[3px] md:text-sm"
          />
          {f("text") ? <p className="text-destructive text-xs">{f("text")!.join(" ")}</p> : null}
        </div>

        <fieldset className="flex flex-col gap-2" disabled={locked}>
          <legend className="mb-1 text-sm font-medium">{qm.options}</legend>
          <p className="text-muted-foreground text-xs">{qm.optionsHint}</p>
          {v.options.map((o, i) => (
            <div key={i} className="flex items-start gap-2">
              <label
                className={cn(
                  "mt-2 flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full border text-xs font-semibold",
                  v.correct === i ? "border-success bg-success text-white" : "border-input",
                )}
                title={qm.correct}
              >
                <input
                  type="radio"
                  name={`${testId}-correct`}
                  className="sr-only"
                  checked={v.correct === i}
                  onChange={() => setV({ ...v, correct: i })}
                  aria-label={`${qm.correct}: ${OPTION_LETTERS[i]}`}
                />
                {OPTION_LETTERS[i]}
              </label>
              <div className="flex flex-1 flex-col gap-1">
                <Input
                  value={o}
                  aria-label={t("questions.option", { letter: OPTION_LETTERS[i] ?? "" })}
                  readOnly={v.type === "true_false"}
                  maxLength={2000}
                  onChange={(e) => {
                    const options = [...v.options];
                    options[i] = e.target.value;
                    setV({ ...v, options });
                  }}
                />
                {optionError(i) ? (
                  <p className="text-destructive text-xs">{optionError(i)!.join(" ")}</p>
                ) : null}
              </div>
              {v.type === "mcq" && v.options.length > MIN_OPTIONS ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={qm.removeOption}
                  onClick={() => {
                    const options = v.options.filter((_x, j) => j !== i);
                    const correct =
                      v.correct === i
                        ? null
                        : v.correct !== null && v.correct > i
                          ? v.correct - 1
                          : v.correct;
                    setV({ ...v, options, correct });
                  }}
                >
                  <X aria-hidden />
                </Button>
              ) : null}
            </div>
          ))}
          {f("options") ? (
            <p className="text-destructive text-xs">{f("options")!.join(" ")}</p>
          ) : null}
          {f("correct") ? (
            <p className="text-destructive text-xs">{f("correct")!.join(" ")}</p>
          ) : null}
          {v.type === "mcq" && v.options.length < MAX_OPTIONS ? (
            <div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setV({ ...v, options: [...v.options, ""] })}
              >
                <Plus aria-hidden />
                {qm.addOption}
              </Button>
            </div>
          ) : null}
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            name="subject"
            label={qm.subject}
            value={v.subject}
            onChange={(e) => setV({ ...v, subject: e.target.value })}
            maxLength={200}
            errors={f("subject")}
          />
          <FormField
            name="topic"
            label={qm.topic}
            value={v.topic}
            onChange={(e) => setV({ ...v, topic: e.target.value })}
            maxLength={200}
            errors={f("topic")}
          />
          <SelectField
            name="difficulty"
            label={qm.difficulty}
            value={v.difficulty}
            onChange={(e) => setV({ ...v, difficulty: e.target.value as Difficulty })}
          >
            {DIFFICULTIES.map((d) => (
              <option key={d} value={d}>
                {qm.difficulties[d]}
              </option>
            ))}
          </SelectField>
          <FormField
            name="points"
            label={qm.points}
            inputMode="decimal"
            value={v.points}
            onChange={(e) => setV({ ...v, points: e.target.value })}
            errors={f("points")}
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending} data-testid={`${testId}-save`}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />}
            {pending ? messages.common.saving : submitLabel}
          </Button>
          {onCancel ? (
            <Button type="button" variant="ghost" onClick={onCancel}>
              {messages.common.cancel}
            </Button>
          ) : null}
        </div>
      </fieldset>
    </form>
  );
}
