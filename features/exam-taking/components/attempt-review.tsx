import { CircleCheck, CircleMinus, CircleX, Info } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import { messages, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { formatPoints, reviewState, type ReviewState } from "../lib/result";
import type { AttemptReview as Review } from "../server/review";

const m = messages.examRoom;

const STATE_UI: Record<Exclude<ReviewState, "neutral">, { label: string; className: string }> = {
  correct: { label: m.reviewCorrect, className: "text-success" },
  wrong: { label: m.reviewWrong, className: "text-destructive" },
  unanswered: { label: m.reviewUnanswered, className: "text-muted-foreground" },
};

function StateIcon({ state }: { state: ReviewState }) {
  if (state === "correct") return <CircleCheck className="text-success size-5" aria-hidden />;
  if (state === "wrong") return <CircleX className="text-destructive size-5" aria-hidden />;
  if (state === "unanswered")
    return <CircleMinus className="text-muted-foreground size-5" aria-hidden />;
  return null;
}

/**
 * Server komponent: savollar bo'yicha tahlil. Faqat server ruxsat bergan maydonlar keladi
 * (tanlov — "to'liq" natijada; to'g'ri javob va izoh — "topshirgach/imtihon tugagach").
 */
export function AttemptReview({ review }: { review: Review }) {
  if (!review.available || review.items.length === 0) return null;
  return (
    <section
      className="flex flex-col gap-4"
      aria-labelledby="review-title"
      data-testid="attempt-review"
    >
      <h2 id="review-title" className="text-lg font-semibold">
        {m.reviewTitle}
      </h2>
      {!review.showAnswers ? (
        <p
          className="text-muted-foreground flex items-start gap-2 text-sm"
          data-testid="review-answers-note"
        >
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          {review.reason === "after_end" ? m.reviewAnswersLater : m.reviewAnswersHidden}
        </p>
      ) : null}
      <ol className="flex flex-col gap-3">
        {review.items.map((item) => {
          const state = reviewState(item);
          const ui = state === "neutral" ? null : STATE_UI[state];
          return (
            <li key={item.position}>
              <Card data-testid="review-item" data-state={state}>
                <CardContent className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-muted-foreground text-sm font-medium">
                      {t("examRoom.reviewQuestion", { n: item.position })}
                    </span>
                    {ui ? (
                      <span
                        className={cn(
                          "flex items-center gap-1.5 text-sm font-medium",
                          ui.className,
                        )}
                      >
                        <StateIcon state={state} />
                        {ui.label}
                        <span className="text-muted-foreground font-normal tabular-nums">
                          ·{" "}
                          {t("examRoom.reviewPoints", {
                            got: formatPoints(item.awardedPoints ?? 0),
                            max: formatPoints(item.points),
                          })}
                        </span>
                      </span>
                    ) : null}
                  </div>
                  <p className="font-medium whitespace-pre-line">{item.text}</p>
                  <ul className="flex flex-col gap-2">
                    {item.options.map((o) => {
                      const selected = item.selectedOptionId === o.id;
                      const correct = item.correctOptionId === o.id;
                      return (
                        <li
                          key={o.id}
                          data-testid="review-option"
                          data-selected={selected ? "true" : undefined}
                          data-correct={correct ? "true" : undefined}
                          className={cn(
                            "flex min-h-11 items-center gap-3 rounded-lg border px-3 py-2",
                            (correct || (selected && item.isCorrect === true)) &&
                              "border-success bg-success-soft",
                            selected &&
                              item.isCorrect === false &&
                              !correct &&
                              "border-destructive bg-destructive-soft",
                          )}
                        >
                          <span className="bg-muted flex size-7 shrink-0 items-center justify-center rounded-md text-sm font-semibold">
                            {o.label}
                          </span>
                          <span className="flex-1">{o.text}</span>
                          {selected ? (
                            <span className="text-muted-foreground text-xs">
                              {m.reviewYourAnswer}
                            </span>
                          ) : null}
                          {correct ? (
                            <span className="text-success text-xs font-medium">
                              {m.reviewCorrectAnswer}
                            </span>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                  {item.explanation ? (
                    <p className="bg-muted rounded-lg p-3 text-sm" data-testid="review-explanation">
                      <span className="font-medium">{m.reviewExplanation}: </span>
                      {item.explanation}
                    </p>
                  ) : null}
                </CardContent>
              </Card>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
