import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { BankForm } from "@/features/questions/components/bank-form";
import { requireUser } from "@/lib/auth/guard";
import { STAFF_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";

export const metadata: Metadata = { title: messages.banks.newBank };

export default async function NewBankPage() {
  await requireUser(STAFF_ROLES);
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <PageHeader title={messages.banks.newBank} />
      <Card>
        <CardContent>
          <BankForm />
        </CardContent>
      </Card>
    </div>
  );
}
