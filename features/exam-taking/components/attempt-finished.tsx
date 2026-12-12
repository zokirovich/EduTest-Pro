import { ArrowLeft, CircleCheckBig, TimerOff } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { messages, t } from "@/lib/i18n";
import { formatDateTime } from "@/lib/time";

import { formatDuration, formatPoints } from "../lib/result";
import type { AttemptState } from "../schemas";
import type { AttemptReview as Review } from "../server/review";
import { AttemptReview } from "./attempt-review";

const m = messages.examRoom;

/** Topshirilgan urinish: savollar va javoblar endi yuborilmaydi; natija — o'qituvchi sozlamasi bo'yicha. */
export function AttemptFinished({ state, review }: { state: AttemptState; review: Review | null }) {
  const r = state.result;
  return (
    <main
      className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center gap-6 px-4 py-10"
      data-testid="attempt-finished"
    >
      <Card>
        <CardContent className="flex flex-col items-center gap-4 text-center">
          {state.autoSubmitted ? (
            <TimerOff className="text-warning size-12" aria-hidden />
          ) : (
            <CircleCheckBig className="text-success size-12" aria-hidden />
          )}
          <h1 className="text-2xl font-semibold" data-testid="attempt-finished-title">
            {state.autoSubmitted ? m.timeUp : m.submittedTitle}
          </h1>
          <p className="text-muted-foreground">{state.examTitle}</p>
          <p data-testid="attempt-finished-text">
            {state.autoSubmitted ? m.autoSubmittedText : m.submittedText}
          </p>
          {state.submittedAt ? (
            <p className="text-muted-foreground text-sm">
              {m.submittedAt}: {formatDateTime(state.submittedAt)}
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card data-testid="attempt-result">
        <CardContent className="flex flex-col gap-3">
          <h2 className="font-semibold">{m.resultTitle}</h2>
          {r ? (
            <>
              <p className="text-3xl font-bold" data-testid="attempt-score">
                {t("examRoom.resultScore", {
                  score: formatPoints(r.score),
                  max: formatPoints(r.maxScore),
                })}
                <span className="text-muted-foreground ml-3 text-xl">
                  {t("examRoom.resultPercent", { percent: r.percent })}
                </span>
              </p>
              <p className={r.passed ? "text-success font-medium" : "text-destructive font-medium"}>
                {r.passed ? m.resultPassed : m.resultFailed}
              </p>
              <p className="text-muted-foreground flex flex-wrap gap-4 text-sm">
                <span data-testid="attempt-total">
                  {t("examRoom.resultTotal", { n: r.totalCount })}
                </span>
                <span data-testid="attempt-time-spent">
                  {t("examRoom.resultTimeSpent", { time: formatDuration(r.timeSpentSeconds) })}
                </span>
              </p>
              {r.correct !== null ? (
                <p
                  className="text-muted-foreground flex flex-wrap gap-4 text-sm"
                  data-testid="attempt-counts"
                >
                  <span>{t("examRoom.resultCorrect", { n: r.correct })}</span>
                  <span>{t("examRoom.resultWrong", { n: r.wrong ?? 0 })}</span>
                  <span>{t("examRoom.resultUnanswered", { n: r.unanswered ?? 0 })}</span>
                </p>
              ) : null}
            </>
          ) : (
            <p className="text-muted-foreground" data-testid="attempt-result-hidden">
              {m.resultHidden}
            </p>
          )}
        </CardContent>
      </Card>

      {review ? <AttemptReview review={review} /> : null}

      <Button asChild variant="outline" className="h-11 w-fit self-center">
        <Link href="/student">
          <ArrowLeft aria-hidden />
          {m.backToDashboard}
        </Link>
      </Button>
    </main>
  );
}
