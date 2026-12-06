import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { ImportWizard } from "@/features/students/components/import-wizard";
import { requireUser } from "@/lib/auth/guard";
import { STAFF_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";

export const metadata: Metadata = { title: messages.importStudents.title };

// Ko'p o'quvchini import qilish (auth hisoblarini yaratish) bir necha soniya olishi mumkin.
export const maxDuration = 60;

export default async function ImportStudentsPage() {
  await requireUser(STAFF_ROLES);
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <PageHeader
        title={messages.importStudents.title}
        description={messages.importStudents.subtitle}
      />
      <ImportWizard />
    </div>
  );
}
