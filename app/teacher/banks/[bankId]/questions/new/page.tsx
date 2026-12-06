import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { QuestionForm } from "@/features/questions/components/question-form";
import { getBank } from "@/features/questions/server/queries";
import { requireUser } from "@/lib/auth/guard";
import { STAFF_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";

export const metadata: Metadata = { title: messages.questions.newTitle };

export default async function NewQuestionPage({ params }: { params: Promise<{ bankId: string }> }) {
  await requireUser(STAFF_ROLES);
  const { bankId } = await params;
  const bank = await getBank(bankId);
  if (!bank) notFound();
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader title={messages.questions.newTitle} description={bank.title} />
      <Card>
        <CardContent>
          <QuestionForm bankId={bank.id} defaults={{ subject: bank.subject ?? undefined }} />
        </CardContent>
      </Card>
    </div>
  );
}
