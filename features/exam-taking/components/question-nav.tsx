"use client";

import { Flag } from "lucide-react";

import { messages, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { navState, type NavState } from "../lib/nav";
import type { ExamQuestion } from "../schemas";

const m = messages.examRoom;

const STYLE: Record<NavState, string> = {
  current: "border-primary bg-primary text-primary-foreground ring-2 ring-primary/40",
  flagged: "border-amber-500 bg-amber-300 text-amber-950 dark:bg-amber-400",
  answered: "border-success bg-success text-white dark:text-slate-950",
  unanswered: "border-border bg-muted text-muted-foreground",
};

const LABEL: Record<NavState, string> = {
  current: m.legendCurrent,
  flagged: m.legendFlagged,
  answered: m.legendAnswered,
  unanswered: m.legendUnanswered,
};

/** Savollar paneli: rang + belgi (faqat rangga tayanmaslik uchun) + ekran o'quvchisi uchun matn. */
export function QuestionNav({
  questions,
  currentIndex,
  answered,
  flagged,
  onJump,
}: {
  questions: readonly ExamQuestion[];
  currentIndex: number;
  answered: ReadonlySet<string>;
  flagged: ReadonlySet<string>;
  onJump: (index: number) => void;
}) {
  return (
    <nav aria-label={m.navTitle} className="flex flex-col gap-4" data-testid="question-nav">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">{m.navTitle}</h2>
        <span className="text-muted-foreground text-sm" data-testid="answered-count">
          {t("examRoom.answeredCount", { n: answered.size, total: questions.length })}
        </span>
      </div>
      <ol className="grid grid-cols-6 gap-2 sm:grid-cols-8 lg:grid-cols-5">
        {questions.map((q, i) => {
          const state = navState({
            current: i === currentIndex,
            flagged: flagged.has(q.id),
            answered: answered.has(q.id),
          });
          return (
            <li key={q.id}>
              <button
                type="button"
                onClick={() => onJump(i)}
                aria-current={i === currentIndex ? "step" : undefined}
                aria-label={`${t("examRoom.question", { n: q.position })}: ${LABEL[state]}${
                  flagged.has(q.id) && state !== "flagged" ? `, ${m.legendFlagged}` : ""
                }`}
                data-testid="nav-item"
                data-state={state}
                className={cn(
                  "relative flex size-11 items-center justify-center rounded-md border-2 text-sm font-semibold transition-colors",
                  "focus-visible:ring-ring/50 outline-none focus-visible:ring-[3px]",
                  STYLE[state],
                )}
              >
                {q.position}
                {flagged.has(q.id) && state !== "flagged" ? (
                  <Flag
                    className="absolute -top-1.5 -right-1.5 size-3.5 fill-amber-400 text-amber-700"
                    aria-hidden
                  />
                ) : null}
              </button>
            </li>
          );
        })}
      </ol>
      <ul className="text-muted-foreground grid grid-cols-2 gap-2 text-xs" aria-hidden>
        {(["answered", "unanswered", "current", "flagged"] as const).map((s) => (
          <li key={s} className="flex items-center gap-2">
            <span className={cn("size-4 rounded border-2", STYLE[s])} />
            {LABEL[s]}
          </li>
        ))}
      </ul>
    </nav>
  );
}
