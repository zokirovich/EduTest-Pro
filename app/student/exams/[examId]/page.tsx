import { ArrowLeft, Info } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { ExamStatusBadge } from "@/components/exam-status-badge";
import { effectiveExamStatus } from "@/features/exams/status";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/guard";
import { messages } from "@/lib/i18n";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/time";

export const metadata: Metadata = { title: messages.pages.examInfoTitle };

const d = messages.dashboard;

export default async function StudentExamPage({ params }: { params: Promise<{ examId: string }> }) {
  await requireUser(["student"]);
  const { examId } = await params;
  if (!z.guid().safeParse(examId).success) notFound();

  // RLS: faqat shu o'quvchiga tayinlangan (qoralama bo'lmagan) imtihon ko'rinadi.
  const supabase = await createSupabaseServerClient();
  const { data: exam } = await supabase
    .from("exams")
    .select("id, title, description, status, start_at, end_at, duration_minutes, question_count")
    .eq("id", examId)
    .maybeSingle();
  if (!exam) notFound();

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
        actions={
          <ExamStatusBadge status={effectiveExamStatus(exam.status, exam.start_at, exam.end_at)} />
        }
      />
      <Card>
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
        </CardContent>
      </Card>
      <Alert variant="info" className="flex gap-2" data-testid="exam-coming-soon">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>{messages.pages.examComingSoon}</span>
      </Alert>
    </div>
  );
}
