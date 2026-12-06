import { Users } from "lucide-react";
import type { Metadata } from "next";

import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { manageableClasses } from "@/features/classes/server/queries";
import { CreateStudentForm } from "@/features/students/components/create-student-form";
import { requireUser } from "@/lib/auth/guard";
import { STAFF_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";

export const metadata: Metadata = { title: messages.students.newStudent };

export default async function NewStudentPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireUser(STAFF_ROLES);
  const sp = await searchParams;
  const classes = await manageableClasses();
  const wanted = typeof sp.class === "string" ? sp.class : "";
  const defaultClassId = classes.some((c) => c.id === wanted)
    ? wanted
    : classes.length === 1
      ? classes[0]!.id
      : "";

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <PageHeader title={messages.students.newStudent} />
      {classes.length === 0 ? (
        <EmptyState icon={Users} title={messages.students.noClassesToAdd} />
      ) : (
        <Card>
          <CardContent>
            <CreateStudentForm classes={classes} defaultClassId={defaultClassId} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
