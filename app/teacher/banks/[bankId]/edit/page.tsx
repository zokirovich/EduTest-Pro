import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { BankForm, DeleteBankButton } from "@/features/questions/components/bank-form";
import { getBank } from "@/features/questions/server/queries";
import { requireUser } from "@/lib/auth/guard";
import { STAFF_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";

export const metadata: Metadata = { title: messages.banks.editBank };

export default async function EditBankPage({ params }: { params: Promise<{ bankId: string }> }) {
  await requireUser(STAFF_ROLES);
  const { bankId } = await params;
  const bank = await getBank(bankId);
  if (!bank) notFound();
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <PageHeader title={messages.banks.editBank} description={bank.title} />
      <Card>
        <CardContent>
          <BankForm bank={bank} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{messages.common.delete}</CardTitle>
          <CardDescription>{messages.banks.deleteHint}</CardDescription>
        </CardHeader>
        <CardContent>
          <DeleteBankButton bankId={bank.id} />
        </CardContent>
      </Card>
    </div>
  );
}
