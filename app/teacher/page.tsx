import { Users } from "lucide-react";
import type { Metadata } from "next";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ResetPasswordButton } from "@/features/users/components/reset-password-button";
import { requireUser } from "@/lib/auth/guard";
import { STAFF_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: messages.teacher.title };

const m = messages.teacher;

export default async function TeacherPage() {
  const user = await requireUser(STAFF_ROLES);
  const supabase = await createSupabaseServerClient();

  // RLS: o'qituvchi faqat o'z sinflarini va ulardagi o'quvchilarni ko'radi; admin/owner — butun tashkilotni.
  const [{ data: org }, { data: classes, error }] = await Promise.all([
    supabase.from("organizations").select("name, slug").eq("id", user.organizationId).single(),
    supabase
      .from("classes")
      .select(
        "id, name, grade, academic_year, class_students(student_id, profiles(id, full_name, login, must_change_password, is_active))",
      )
      .order("name"),
  ]);
  if (error) throw new Error(`classes: ${error.code}`);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight" data-testid="teacher-title">
            {m.title}
          </h1>
          <p className="text-muted-foreground">{org?.name}</p>
        </div>
        {org ? (
          <div className="bg-card rounded-lg border px-4 py-2 text-sm">
            <span className="text-muted-foreground">{m.orgCode}: </span>
            <code className="font-mono font-semibold" data-testid="org-code">
              {org.slug}
            </code>
            <p className="text-muted-foreground text-xs">{m.orgCodeHint}</p>
          </div>
        ) : null}
      </div>

      <h2 className="text-lg font-semibold">{m.myClasses}</h2>
      {!classes?.length ? <p className="text-muted-foreground">{m.noClasses}</p> : null}

      {classes?.map((c) => {
        const students = c.class_students
          .map((cs) => cs.profiles)
          .filter((p): p is NonNullable<typeof p> => Boolean(p))
          .sort((a, b) => a.full_name.localeCompare(b.full_name, "uz"));
        return (
          <Card key={c.id}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Users className="text-primary size-4" aria-hidden />
                {c.name}
              </CardTitle>
              <CardDescription>
                {c.academic_year} · {students.length} {m.students}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {students.length === 0 ? (
                <p className="text-muted-foreground text-sm">{m.noStudents}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-muted-foreground border-b text-left">
                        <th className="py-2 pr-4 font-medium">{m.colName}</th>
                        <th className="py-2 pr-4 font-medium">{m.colLogin}</th>
                        <th className="py-2 pr-4 font-medium">{m.colStatus}</th>
                        <th className="py-2 font-medium">{m.colActions}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {students.map((s) => (
                        <tr key={s.id} className="border-b align-top last:border-0">
                          <td className="py-2 pr-4">{s.full_name}</td>
                          <td className="py-2 pr-4 font-mono">{s.login}</td>
                          <td className="py-2 pr-4">
                            {s.must_change_password ? (
                              <span className="text-muted-foreground text-xs">{m.mustChange}</span>
                            ) : (
                              <span className="text-success text-xs">{m.active}</span>
                            )}
                          </td>
                          <td className="py-2">
                            <ResetPasswordButton studentId={s.id} studentName={s.full_name} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
