import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { ImportStart } from "@/features/questions/components/import-start";
import { getBank } from "@/features/questions/server/queries";
import { requireUser } from "@/lib/auth/guard";
import { STAFF_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";

export const metadata: Metadata = { title: messages.importQuestions.title };

// Katta DOCX/PDF tahlili bir necha soniya olishi mumkin.
export const maxDuration = 60;

export default async function ImportQuestionsPage({
  params,
}: {
  params: Promise<{ bankId: string }>;
}) {
  await requireUser(STAFF_ROLES);
  const { bankId } = await params;
  const bank = await getBank(bankId);
  if (!bank) notFound();
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        title={messages.importQuestions.title}
        description={`${bank.title} · ${messages.importQuestions.subtitle}`}
      />
      <ImportStart bankId={bank.id} defaultSubject={bank.subject} />
    </div>
  );
}
