import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ClassForm } from "@/features/classes/components/class-form";
import { DeleteClassButton } from "@/features/classes/components/delete-class-button";
import { getClass, listStaff } from "@/features/classes/server/queries";
import { requireUser } from "@/lib/auth/guard";
import { ADMIN_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";

export const metadata: Metadata = { title: messages.classes.editClass };

const m = messages.classes;

export default async function EditClassPage({ params }: { params: Promise<{ classId: string }> }) {
  const user = await requireUser(ADMIN_ROLES);
  const { classId } = await params;
  const cls = await getClass(classId);
  if (!cls) notFound();
  const staff = await listStaff(user.organizationId);

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <PageHeader title={m.editClass} description={`${cls.name} · ${cls.academicYear}`} />
      <Card>
        <CardContent>
          <ClassForm
            classId={cls.id}
            staff={staff}
            initial={{
              name: cls.name,
              grade: cls.grade ? String(cls.grade) : "",
              academicYear: cls.academicYear,
              teacherId: cls.teacherId ?? "",
            }}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{messages.common.delete}</CardTitle>
          <CardDescription>
            {cls.students > 0 ? m.notEmpty.replace("{count}", String(cls.students)) : m.deleteHint}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DeleteClassButton classId={cls.id} />
        </CardContent>
      </Card>
    </div>
  );
}
