import { GraduationCap } from "lucide-react";
import type { Metadata } from "next";

import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ResetPasswordButton } from "@/features/users/components/reset-password-button";
import { requireUser } from "@/lib/auth/guard";
import { STAFF_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: messages.pages.studentsTitle };

const p = messages.pages;
const t = messages.teacher;

export default async function StudentsPage() {
  await requireUser(STAFF_ROLES);
  const supabase = await createSupabaseServerClient();

  // RLS: o'qituvchi faqat o'z sinflaridagi o'quvchilarni ko'radi.
  const { data: classes, error } = await supabase
    .from("classes")
    .select("name, class_students(profiles(id, full_name, login, must_change_password))")
    .order("name");
  if (error) throw new Error(`classes: ${error.code}`);

  const rows = (classes ?? [])
    .flatMap((c) =>
      c.class_students
        .map((cs) => cs.profiles)
        .filter((s): s is NonNullable<typeof s> => Boolean(s))
        .map((s) => ({ ...s, className: c.name })),
    )
    .sort(
      (a, b) =>
        a.className.localeCompare(b.className, "uz") ||
        a.full_name.localeCompare(b.full_name, "uz"),
    );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={p.studentsTitle} description={p.studentsSubtitle} />
      {rows.length === 0 ? (
        <EmptyState icon={GraduationCap} title={p.noStudentsTitle} description={p.noStudentsHint} />
      ) : (
        <Card className="py-2">
          <CardContent className="px-2">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t.colName}</TableHead>
                  <TableHead>{p.colClass}</TableHead>
                  <TableHead>{t.colLogin}</TableHead>
                  <TableHead>{t.colStatus}</TableHead>
                  <TableHead>{t.colActions}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((s) => (
                  <TableRow key={`${s.id}-${s.className}`} className="align-top">
                    <TableCell className="font-medium">{s.full_name}</TableCell>
                    <TableCell>{s.className}</TableCell>
                    <TableCell className="font-mono">{s.login}</TableCell>
                    <TableCell>
                      {s.must_change_password ? (
                        <Badge variant="warning">{t.mustChange}</Badge>
                      ) : (
                        <Badge variant="success">{t.active}</Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      <ResetPasswordButton studentId={s.id} studentName={s.full_name} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
