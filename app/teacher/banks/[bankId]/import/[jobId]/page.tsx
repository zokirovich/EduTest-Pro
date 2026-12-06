import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { ImportReview } from "@/features/questions/components/import-review";
import { getBank, getImportJob } from "@/features/questions/server/queries";
import { ocrConfigured } from "@/features/questions/server/ocr";
import { requireUser } from "@/lib/auth/guard";
import { STAFF_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";

export const metadata: Metadata = { title: messages.importQuestions.reviewTitle };

// OCR fon jarayoni (after) shu chegaraga qadar ishlaydi (Vercel Hobby: 60 s).
export const maxDuration = 60;

export default async function ImportJobPage({
  params,
}: {
  params: Promise<{ bankId: string; jobId: string }>;
}) {
  await requireUser(STAFF_ROLES);
  const { bankId, jobId } = await params;
  const bank = await getBank(bankId);
  if (!bank) notFound();
  // RLS: faqat ish egasi yoki admin ko'radi
  const data = await getImportJob(bank.id, jobId);
  if (!data) notFound();
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <PageHeader title={messages.importQuestions.reviewTitle} description={bank.title} />
      <ImportReview
        bankId={bank.id}
        job={data.job}
        items={data.items}
        ocrAvailable={ocrConfigured()}
      />
    </div>
  );
}
