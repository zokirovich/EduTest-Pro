import { ArrowLeft, CheckCircle2, Info, ShieldAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { ExamStatusBadge } from "@/components/exam-status-badge";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { StartExamButton } from "@/features/exam-taking/components/start-exam-button";
import { listMyAttempts } from "@/features/exam-taking/server/state";
import { effectiveExamStatus } from "@/features/exams/status";
import { requireUser } from "@/lib/auth/guard";
import { messages, t } from "@/lib/i18n";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/time";

export const metadata: Metadata = { title: messages.pages.examInfoTitle };

const d = messages.dashboard;
const m = messages.examRoom;

export default async function StudentExamPage({ params }: { params: Promise<{ examId: string }> }) {
  await requireUser(["student"]);
  const { examId } = await params;
  if (!z.guid().safeParse(examId).success) notFound();

  // RLS: faqat shu o'quvchiga tayinlangan (qoralama bo'lmagan) imtihon ko'rinadi.
  const supabase = await createSupabaseServerClient();
  const { data: exam } = await supabase
    .from("exams")
    .select(
      "id, title, description, status, start_at, end_at, duration_minutes, question_count, max_attempts, anti_cheat",
    )
    .eq("id", examId)
    .maybeSingle();
  if (!exam) notFound();

  const status = effectiveExamStatus(exam.status, exam.start_at, exam.end_at);
  const attempts = await listMyAttempts(exam.id);
  // Muddat serverda: ochiq urinish faqat deadline'gacha "davom ettiriladi" (keyin server avto-topshiradi).
  const open = attempts.find(
    (a) => a.status === "in_progress" && Date.parse(a.deadline_at) > Date.now(),
  );
  const finished = attempts.find((a) => a.status !== "in_progress");
  const used = attempts.length;
  const canStart = status === "active" && used < exam.max_attempts;

  let blocked: string | null = null;
  if (!open && !canStart) {
    if (status === "scheduled") blocked = m.notActiveYet;
    else if (status !== "active") blocked = m.finishedExam;
    else blocked = m.noAttemptsLeft;
  }

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Button asChild variant="ghost" className="w-fit">
        <Link href="/student">
          <ArrowLeft aria-hidden />
          {messages.pages.back}
        </Link>
      </Button>
      <PageHeader
        title={exam.title}
        description={exam.description ?? undefined}
        actions={<ExamStatusBadge status={status} />}
      />
      <Card data-testid="exam-info">
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <p className="text-sm">
            <span className="text-muted-foreground">{d.starts}: </span>
            {exam.start_at ? formatDateTime(exam.start_at) : "—"}
          </p>
          <p className="text-sm">
            <span className="text-muted-foreground">{d.ends}: </span>
            {exam.end_at ? formatDateTime(exam.end_at) : "—"}
          </p>
          <p className="text-sm">
            <span className="text-muted-foreground">{d.duration}: </span>
            {d.minutes.replace("{n}", String(exam.duration_minutes))}
          </p>
          <p className="text-sm">
            <span className="text-muted-foreground">{d.questions}: </span>
            {exam.question_count}
          </p>
          <p className="text-sm" data-testid="exam-attempts-used">
            {t("examRoom.attemptsUsed", { used, max: exam.max_attempts })}
          </p>
        </CardContent>
      </Card>

      {open || canStart ? (
        <Card>
          <CardContent className="flex flex-col gap-4">
            <h2 className="flex items-center gap-2 font-semibold">
              <Info className="size-4" aria-hidden />
              {m.rulesTitle}
            </h2>
            <ul className="text-muted-foreground list-disc space-y-1 pl-5 text-sm">
              {m.rules.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
            {exam.anti_cheat ? (
              <Alert variant="warning" className="flex gap-2" data-testid="anti-cheat-notice">
                <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>{m.antiCheatNotice}</span>
              </Alert>
            ) : null}
            <StartExamButton examId={exam.id} resume={Boolean(open)} />
          </CardContent>
        </Card>
      ) : null}

      {blocked ? (
        <Alert variant="info" data-testid="exam-blocked">
          {blocked}
        </Alert>
      ) : null}

      {finished ? (
        <Button asChild variant="outline" className="w-fit">
          <Link href={`/exam/${finished.id}`} data-testid="exam-view-result">
            <CheckCircle2 aria-hidden />
            {m.viewResult}
          </Link>
        </Button>
      ) : null}
    </div>
  );
}
