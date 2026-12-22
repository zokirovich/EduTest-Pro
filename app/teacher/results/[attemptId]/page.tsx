import { ArrowLeft, CircleCheck, CircleMinus, CircleX, Clock, Info } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { formatDuration } from "@/features/exam-taking/lib/result";
import { attemptDetail } from "@/features/results/server/queries";
import { requireUser } from "@/lib/auth/guard";
import { STAFF_ROLES } from "@/lib/auth/types";
import { auditAfterResponse } from "@/lib/http/staff-route";
import { messages, t } from "@/lib/i18n";
import { formatDateTime } from "@/lib/time";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: messages.results.title };

const rm = messages.results;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fmt = (n: number) => String(Math.round(n * 100) / 100);

export default async function ResultDetailPage({
  params,
}: {
  params: Promise<{ attemptId: string }>;
}) {
  const user = await requireUser(STAFF_ROLES);
  const { attemptId } = await params;
  if (!UUID.test(attemptId)) notFound();
  // Bazada can_manage_exam: begona urinish → null (404, mavjudligi ham oshkor qilinmaydi).
  const detail = await attemptDetail(attemptId);
  if (!detail) notFound();

  await auditAfterResponse(
    user,
    "results.view_attempt",
    { examId: detail.examId, studentId: detail.studentId },
    { type: "exam_attempt", id: detail.attemptId },
  );

  const name =
    detail.lastName || detail.firstName
      ? `${detail.lastName ?? ""} ${detail.firstName ?? ""}`.trim()
      : detail.fullName;
  const r = detail.result;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Button asChild variant="ghost" size="sm" className="-ml-2">
          <Link href={`/teacher/results?exam=${detail.examId}`}>
            <ArrowLeft aria-hidden />
            {rm.backToResults}
          </Link>
        </Button>
      </div>
      <PageHeader
        title={t("results.detailTitle", { name })}
        description={t("results.detailSubtitle", {
          exam: detail.examTitle,
          attempt: detail.attemptNo,
        })}
        testId="result-detail-title"
      />

      <Card>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="text-muted-foreground text-sm">{rm.detailStudent}</p>
            <p className="font-medium">{name}</p>
            <p className="text-muted-foreground text-sm">
              {detail.login}
              {detail.className ? ` · ${detail.className}` : ""}
            </p>
          </div>
          <div>
            <p className="text-muted-foreground text-sm">{rm.colScore}</p>
            {r ? (
              <>
                <p className="text-2xl font-semibold tabular-nums" data-testid="detail-score">
                  {fmt(r.score)} / {fmt(r.maxScore)} · {r.percent.toFixed(1)}%
                </p>
                <div className="mt-1 flex flex-wrap gap-1">
                  <Badge variant={r.passed ? "success" : "danger"}>
                    {r.passed ? rm.statusPassed : rm.statusFailed}
                  </Badge>
                  {detail.autoSubmitted ? (
                    <Badge variant="warning">{rm.statusExpired}</Badge>
                  ) : null}
                </div>
              </>
            ) : (
              <p className="text-muted-foreground">—</p>
            )}
          </div>
          <div>
            <p className="text-muted-foreground text-sm">
              {rm.colCorrect} / {rm.colWrong} / {rm.colUnanswered}
            </p>
            <p className="text-lg font-medium tabular-nums" data-testid="detail-counts">
              {r ? `${r.correct} / ${r.wrong} / ${r.unanswered}` : "—"}
            </p>
            <p className="text-muted-foreground text-sm">
              {rm.detailTime}: {r ? formatDuration(r.timeSpentSeconds) : "—"}
            </p>
          </div>
          <div className="text-sm">
            <p>
              <span className="text-muted-foreground">{rm.detailStarted}: </span>
              {formatDateTime(detail.startedAt)}
            </p>
            <p>
              <span className="text-muted-foreground">{rm.detailSubmitted}: </span>
              {detail.submittedAt ? formatDateTime(detail.submittedAt) : "—"}
            </p>
            {detail.antiCheat ? (
              <p data-testid="detail-focus-lost">
                <span className="text-muted-foreground">{rm.detailFocusLost}: </span>
                {t("results.detailFocusLostValue", { n: detail.focusLostCount })}
              </p>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {detail.status === "in_progress" ? (
        <Alert className="flex items-start gap-2">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          {rm.detailInProgress}
        </Alert>
      ) : null}

      <p className="text-muted-foreground flex items-start gap-2 text-sm">
        <Clock className="mt-0.5 size-4 shrink-0" aria-hidden />
        {rm.detailTimeNote}
      </p>

      <ol className="flex flex-col gap-3">
        {detail.items.map((item) => {
          const state =
            item.isCorrect === null
              ? "pending"
              : item.selectedOptionId === null
                ? "unanswered"
                : item.isCorrect
                  ? "correct"
                  : "wrong";
          const selected = item.options.find((o) => o.id === item.selectedOptionId);
          const correct = item.options.find((o) => o.id === item.correctOptionId);
          return (
            <li key={item.position}>
              <Card data-testid="detail-item" data-state={state}>
                <CardContent className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-muted-foreground text-sm font-medium">
                      {t("results.detailQuestion", { n: item.position })}
                    </span>
                    <span
                      className={cn(
                        "flex items-center gap-1.5 text-sm font-medium",
                        state === "correct" && "text-success",
                        state === "wrong" && "text-destructive",
                        (state === "unanswered" || state === "pending") && "text-muted-foreground",
                      )}
                    >
                      {state === "correct" ? <CircleCheck className="size-4" aria-hidden /> : null}
                      {state === "wrong" ? <CircleX className="size-4" aria-hidden /> : null}
                      {state === "unanswered" ? (
                        <CircleMinus className="size-4" aria-hidden />
                      ) : null}
                      {state === "correct"
                        ? messages.examRoom.reviewCorrect
                        : state === "wrong"
                          ? messages.examRoom.reviewWrong
                          : state === "unanswered"
                            ? rm.detailNoAnswer
                            : "—"}
                      <span className="text-muted-foreground font-normal tabular-nums">
                        ·{" "}
                        {t("examRoom.reviewPoints", {
                          got: fmt(item.awardedPoints ?? 0),
                          max: fmt(item.points),
                        })}
                      </span>
                    </span>
                  </div>
                  <p className="font-medium whitespace-pre-line" data-testid="detail-question-text">
                    {item.text}
                  </p>
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {item.options.map((o) => {
                      const isSel = o.id === item.selectedOptionId;
                      const isKey = o.id === item.correctOptionId;
                      return (
                        <li
                          key={o.id}
                          data-testid="detail-option"
                          data-selected={isSel ? "true" : undefined}
                          data-correct={isKey ? "true" : undefined}
                          className={cn(
                            "flex min-h-10 items-center gap-2 rounded-lg border px-3 py-1.5 text-sm",
                            isKey && "border-success bg-success-soft",
                            isSel && !isKey && "border-destructive bg-destructive-soft",
                          )}
                        >
                          <span className="bg-muted flex size-6 shrink-0 items-center justify-center rounded text-xs font-semibold">
                            {o.label}
                          </span>
                          <span className="flex-1">{o.text}</span>
                        </li>
                      );
                    })}
                  </ul>
                  <dl className="grid gap-1 text-sm sm:grid-cols-3">
                    <div>
                      <dt className="text-muted-foreground">{rm.detailStudentAnswer}</dt>
                      <dd data-testid="detail-student-answer">
                        {selected ? `${selected.label}) ${selected.text}` : rm.detailNoAnswer}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">{rm.detailCorrectAnswer}</dt>
                      <dd data-testid="detail-correct-answer">
                        {correct ? `${correct.label}) ${correct.text}` : "—"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">{rm.colTime}</dt>
                      <dd data-testid="detail-question-time">
                        {item.timeSpentSeconds > 0 ? formatDuration(item.timeSpentSeconds) : "—"}
                      </dd>
                    </div>
                  </dl>
                  {item.explanation ? (
                    <p className="bg-muted rounded-lg p-3 text-sm">
                      <span className="font-medium">{messages.examRoom.reviewExplanation}: </span>
                      {item.explanation}
                    </p>
                  ) : null}
                </CardContent>
              </Card>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
