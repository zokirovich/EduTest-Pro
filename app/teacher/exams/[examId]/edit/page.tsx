import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { ExamForm } from "@/features/exams/components/exam-form";
import { getExam, getExamFormOptions } from "@/features/exams/server/queries";
import { requireUser } from "@/lib/auth/guard";
import { STAFF_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";

export const metadata: Metadata = { title: messages.exams.editTitle };

export default async function EditExamPage({ params }: { params: Promise<{ examId: string }> }) {
  await requireUser(STAFF_ROLES);
  const { examId } = await params;
  // RLS: boshqa o'qituvchining imtihoni ko'rinmaydi → 404
  const [exam, options] = await Promise.all([getExam(examId), getExamFormOptions()]);
  if (!exam) notFound();
  // Yakunlangan/arxivdagi imtihon tahrirlanmaydi (bazada ham taqiqlangan)
  if (exam.status === "completed" || exam.status === "archived")
    redirect(`/teacher/exams/${exam.id}`);

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <PageHeader title={messages.exams.editTitle} description={exam.title} />
      <ExamForm exam={exam} options={options} />
    </div>
  );
}
