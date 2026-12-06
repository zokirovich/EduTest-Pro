import { KeyRound } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { manageableClasses } from "@/features/classes/server/queries";
import { EditStudentForm } from "@/features/students/components/edit-student-form";
import { StudentStatusActions } from "@/features/students/components/student-status-actions";
import { getStudent } from "@/features/students/server/queries";
import { ResetPasswordButton } from "@/features/users/components/reset-password-button";
import { requireUser } from "@/lib/auth/guard";
import { STAFF_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";

export const metadata: Metadata = { title: messages.students.editTitle };

const sm = messages.students;

export default async function StudentPage({ params }: { params: Promise<{ studentId: string }> }) {
  await requireUser(STAFF_ROLES);
  const { studentId } = await params;
  // RLS: boshqa sinf/tashkilot o'quvchisi ko'rinmaydi → 404 (mavjudligi ham oshkor qilinmaydi).
  const student = await getStudent(studentId);
  if (!student) notFound();
  const classes = await manageableClasses();

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <PageHeader title={student.fullName} description={sm.editTitle} testId="student-title" />
      <Card>
        <CardContent>
          <EditStudentForm student={student} classes={classes} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="text-primary size-4" aria-hidden />
            {sm.statusCard}
          </CardTitle>
          <CardDescription>{messages.teacher.resetPassword}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <ResetPasswordButton studentId={student.id} studentName={student.fullName} />
          <StudentStatusActions studentId={student.id} isActive={student.isActive} />
        </CardContent>
      </Card>
    </div>
  );
}
