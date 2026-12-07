import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { ExamForm } from "@/features/exams/components/exam-form";
import { getExamFormOptions } from "@/features/exams/server/queries";
import { requireUser } from "@/lib/auth/guard";
import { STAFF_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";

export const metadata: Metadata = { title: messages.exams.newTitle };

export default async function NewExamPage() {
  await requireUser(STAFF_ROLES);
  const options = await getExamFormOptions();
  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <PageHeader title={messages.exams.newTitle} description={messages.exams.subtitle} />
      <ExamForm options={options} />
    </div>
  );
}
