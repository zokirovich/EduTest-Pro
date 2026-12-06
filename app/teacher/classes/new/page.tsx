import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { ClassForm } from "@/features/classes/components/class-form";
import { listStaff } from "@/features/classes/server/queries";
import { requireUser } from "@/lib/auth/guard";
import { ADMIN_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";
import { currentAcademicYear } from "@/lib/time";

export const metadata: Metadata = { title: messages.classes.newClass };

export default async function NewClassPage() {
  // Faqat owner/admin: o'qituvchi /teacher ga qaytariladi (server action ham rolni qayta tekshiradi).
  const user = await requireUser(ADMIN_ROLES);
  const staff = await listStaff(user.organizationId);

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <PageHeader title={messages.classes.newClass} />
      <Card>
        <CardContent>
          <ClassForm
            staff={staff}
            initial={{ name: "", grade: "", academicYear: currentAcademicYear(), teacherId: "" }}
          />
        </CardContent>
      </Card>
    </div>
  );
}
