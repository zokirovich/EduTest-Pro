"use client";

import { Check, Flag, Loader2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { messages, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import type { ExamQuestion } from "../schemas";

const m = messages.examRoom;

/** Bitta savol: katta teginish maydonli variantlar (≥ 56 px), radio-guruh semantikasi. */
export function QuestionCard({
  question,
  total,
  selected,
  pending,
  flagged,
  current,
  disabled,
  onSelect,
  onToggleFlag,
  onFocusQuestion,
}: {
  question: ExamQuestion;
  total: number;
  selected: string | null | undefined;
  pending: boolean;
  flagged: boolean;
  current: boolean;
  disabled: boolean;
  onSelect: (optionId: string | null) => void;
  onToggleFlag: () => void;
  onFocusQuestion?: () => void;
}) {
  const titleId = `q-title-${question.id}`;
  return (
    <article
      id={`question-${question.position}`}
      aria-labelledby={titleId}
      data-testid="question"
      data-question-id={question.id}
      data-position={question.position}
      data-current={current ? "true" : "false"}
      onFocusCapture={onFocusQuestion}
      className={cn(
        "bg-card flex scroll-mt-28 flex-col gap-5 rounded-xl border p-4 shadow-sm sm:p-6",
        current && onFocusQuestion ? "border-primary ring-primary/30 ring-2" : "border-border",
      )}
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-muted-foreground flex items-center gap-3 text-sm">
          <span id={titleId} className="text-foreground font-semibold">
            {t("examRoom.question", { n: question.position })}
          </span>
          <span>{t("examRoom.questionOf", { n: question.position, total })}</span>
          <span>{t("examRoom.points", { n: question.points })}</span>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn(
            "h-10 min-w-10",
            flagged &&
              "border-amber-500 bg-amber-300 text-amber-950 hover:bg-amber-200 dark:bg-amber-400",
          )}
          aria-pressed={flagged}
          onClick={onToggleFlag}
          disabled={disabled}
          data-testid="question-flag"
        >
          <Flag aria-hidden />
          <span>{flagged ? m.unflag : m.flag}</span>
        </Button>
      </header>

      <p className="text-lg leading-relaxed whitespace-pre-wrap" data-testid="question-text">
        {question.text}
      </p>

      <fieldset className="flex flex-col gap-3" disabled={disabled}>
        <legend className="sr-only">{t("examRoom.question", { n: question.position })}</legend>
        {question.options.map((o) => {
          const isSelected = selected === o.id;
          return (
            <label
              key={o.id}
              data-testid="option"
              data-option-id={o.id}
              data-selected={isSelected ? "true" : "false"}
              className={cn(
                "flex min-h-14 cursor-pointer items-center gap-4 rounded-lg border-2 px-4 py-3 text-base transition-colors",
                "has-[:focus-visible]:ring-ring/50 has-[:focus-visible]:ring-[3px]",
                isSelected
                  ? "border-primary bg-accent text-accent-foreground"
                  : "border-border hover:bg-muted",
                disabled && "cursor-not-allowed opacity-60",
              )}
            >
              <input
                type="radio"
                className="sr-only"
                name={`q-${question.id}`}
                value={o.id}
                checked={isSelected}
                onChange={() => onSelect(o.id)}
              />
              <span
                aria-hidden
                className={cn(
                  "flex size-9 shrink-0 items-center justify-center rounded-full border-2 font-semibold",
                  isSelected ? "border-primary bg-primary text-primary-foreground" : "border-input",
                )}
              >
                {o.label}
              </span>
              <span className="min-w-0 break-words">{o.text}</span>
            </label>
          );
        })}
      </fieldset>

      <footer className="flex min-h-9 items-center justify-between gap-2 text-sm">
        <span
          className="text-muted-foreground flex items-center gap-1.5"
          data-testid="question-save-state"
        >
          {selected ? (
            pending ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden />
                {m.syncSaving}
              </>
            ) : (
              <>
                <Check className="text-success size-4" aria-hidden />
                {m.syncSaved}
              </>
            )
          ) : null}
        </span>
        {selected ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onSelect(null)}
            disabled={disabled}
          >
            <X aria-hidden />
            {m.clear}
          </Button>
        ) : null}
      </footer>
    </article>
  );
}
