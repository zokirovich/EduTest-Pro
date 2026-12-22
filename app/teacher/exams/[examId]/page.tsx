import { ArrowLeft, ChartColumn, CheckCircle2, Info, Trophy } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ExamStatusBadge } from "@/components/exam-status-badge";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ExamActions } from "@/features/exams/components/exam-actions";
import { getExam } from "@/features/exams/server/queries";
import { requireUser } from "@/lib/auth/guard";
import { STAFF_ROLES } from "@/lib/auth/types";
import { messages, t } from "@/lib/i18n";
import { formatDateTime } from "@/lib/time";

export const metadata: Metadata = { title: messages.exams.details };

const em = messages.exams;

const SAVED: Record<string, string> = {
  created: em.created,
  saved: em.saved,
  published: em.published,
  unpublished: em.unpublished,
  archived: em.archived,
  copied: em.copied,
};

function Row({
  label,
  children,
  testId,
}: {
  label: string;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-4">
      <dt className="text-muted-foreground text-sm sm:w-56 sm:shrink-0">{label}</dt>
      <dd className="text-sm font-medium" data-testid={testId}>
        {children}
      </dd>
    </div>
  );
}

export default async function ExamPage({
  params,
  searchParams,
}: {
  params: Promise<{ examId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireUser(STAFF_ROLES);
  const { examId } = await params;
  const exam = await getExam(examId);
  if (!exam) notFound();
  const sp = await searchParams;
  const saved = typeof sp.saved === "string" ? SAVED[sp.saved] : undefined;
  const s = exam.stats;

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <Button asChild variant="ghost" className="w-fit">
        <Link href="/teacher/exams">
          <ArrowLeft aria-hidden />
          {em.title}
        </Link>
      </Button>
      <PageHeader
        title={exam.title}
        description={exam.description ?? undefined}
        testId="exam-title"
        actions={<ExamStatusBadge status={exam.status} />}
      />

      {saved ? (
        <Alert variant="success" className="flex items-center gap-2" data-testid="exam-saved">
          <CheckCircle2 className="text-success size-4" aria-hidden />
          {saved}
        </Alert>
      ) : null}

      <ExamActions examId={exam.id} status={exam.status} hasAttempts={s.attempts > 0} />

      {s.attempts > 0 ? (
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href={`/teacher/results?exam=${exam.id}`} data-testid="exam-results-link">
              <Trophy aria-hidden />
              {messages.results.title}
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={`/teacher/exams/${exam.id}/analysis`} data-testid="exam-analysis-link">
              <ChartColumn aria-hidden />
              {messages.analysis.title}
            </Link>
          </Button>
        </div>
      ) : null}

      {exam.status === "scheduled" || exam.status === "active" ? (
        <Alert variant="info" className="flex gap-2">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{em.statusAuto}</span>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{em.details}</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="flex flex-col gap-3">
            <Row label={em.bank}>
              <Link href={`/teacher/banks/${exam.bankId}`} className="hover:underline">
                {exam.bankTitle ?? "—"}
              </Link>{" "}
              <span className="text-muted-foreground font-normal">
                ({t("exams.bankAvailable", { n: exam.bankAvailable })})
              </span>
            </Row>
            <Row label={em.subject}>{exam.subjectName ?? "—"}</Row>
            <Row label={em.sectionQuestions} testId="exam-points">
              {exam.questionCount} × {exam.questionPoints} = {exam.totalPoints} ball
            </Row>
            <Row label={em.duration}>{t("exams.minutes", { n: exam.durationMinutes })}</Row>
            <Row label={em.colWindow} testId="exam-window">
              {exam.startAt && exam.endAt
                ? `${formatDateTime(exam.startAt)} — ${formatDateTime(exam.endAt)}`
                : em.noWindow}
            </Row>
            <Row label={em.maxAttempts}>{exam.maxAttempts}</Row>
            <Row label={em.passPercent}>{exam.passPercent}%</Row>
            <Row label={em.shuffleQuestions}>{exam.shuffleQuestions ? em.yes : em.no}</Row>
            <Row label={em.shuffleOptions}>{exam.shuffleOptions ? em.yes : em.no}</Row>
            <Row label={em.antiCheat}>{exam.antiCheat ? em.yes : em.no}</Row>
            <Row label={em.resultVisibility}>
              {em.resultVisibilityOptions[exam.resultVisibility]}
            </Row>
            <Row label={em.answersVisibility}>
              {em.answersVisibilityOptions[exam.answersVisibility]}
            </Row>
            {exam.copiedFrom ? (
              <Row label={em.copiedFrom}>
                <Link href={`/teacher/exams/${exam.copiedFrom}`} className="hover:underline">
                  {em.details}
                </Link>
              </Row>
            ) : null}
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {em.assigned} ·{" "}
            <span data-testid="exam-assigned-count">
              {t("exams.assignedTotal", { n: exam.assignedStudents })}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          {exam.classes.length ? (
            <ul className="flex flex-wrap gap-2" data-testid="exam-classes">
              {exam.classes.map((c) => (
                <li key={c.id} className="rounded-md border px-3 py-1">
                  {t("exams.classOption", { name: c.name, n: c.studentCount })}
                </li>
              ))}
            </ul>
          ) : null}
          {exam.students.length ? (
            <ul className="flex flex-col gap-1" data-testid="exam-individual">
              {exam.students.map((st) => (
                <li key={st.id}>
                  {st.fullName} <span className="text-muted-foreground">({st.login})</span>
                </li>
              ))}
            </ul>
          ) : null}
          {!exam.classes.length && !exam.students.length ? (
            <p className="text-muted-foreground">—</p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{em.stats}</CardTitle>
          <p className="text-muted-foreground text-sm">{em.statsHint}</p>
        </CardHeader>
        <CardContent>
          {s.attempts === 0 ? (
            <p className="text-muted-foreground text-sm" data-testid="exam-stats-empty">
              {em.noAttempts}
            </p>
          ) : (
            <dl className="grid gap-3 sm:grid-cols-2" data-testid="exam-stats">
              <Row label={em.statsAttempts}>{s.attempts}</Row>
              <Row label={em.statsStudents}>{s.students}</Row>
              <Row label={em.statsQuestionsUsed}>
                {s.questionsUsed} / {exam.bankAvailable}
              </Row>
              <Row label={em.statsSpread}>
                {s.minUsed ?? 0} – {s.maxUsed ?? 0}
              </Row>
              <Row label={em.statsInProgress}>{s.inProgress}</Row>
              <Row label={em.statsFinished}>
                {s.finished}
                {s.autoSubmitted > 0
                  ? ` (${em.statsAutoSubmitted.replace("{n}", String(s.autoSubmitted))})`
                  : ""}
              </Row>
              {exam.antiCheat ? (
                <Row label={em.statsFocusFlagged}>
                  <span data-testid="exam-focus-flagged">{s.focusFlagged}</span>
                </Row>
              ) : null}
            </dl>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
