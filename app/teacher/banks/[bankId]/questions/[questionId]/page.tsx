import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { QuestionForm } from "@/features/questions/components/question-form";
import { getBank, getQuestion } from "@/features/questions/server/queries";
import { requireUser } from "@/lib/auth/guard";
import { STAFF_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";

export const metadata: Metadata = { title: messages.questions.editTitle };

export default async function EditQuestionPage({
  params,
}: {
  params: Promise<{ bankId: string; questionId: string }>;
}) {
  await requireUser(STAFF_ROLES);
  const { bankId, questionId } = await params;
  const bank = await getBank(bankId);
  if (!bank) notFound();
  const q = await getQuestion(bank.id, questionId);
  if (!q) notFound();
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader title={messages.questions.editTitle} description={bank.title} />
      <Card>
        <CardContent>
          <QuestionForm
            bankId={bank.id}
            question={{
              id: q.id,
              inUse: q.inUse,
              text: q.text,
              type: q.type,
              options: q.options,
              correct: q.correct,
              subject: q.subject,
              topic: q.topic,
              difficulty: q.difficulty,
              points: q.points,
            }}
          />
        </CardContent>
      </Card>
    </div>
  );
}
