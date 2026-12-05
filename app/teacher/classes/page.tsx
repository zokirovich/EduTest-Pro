import { Users } from "lucide-react";
import type { Metadata } from "next";

import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/guard";
import { STAFF_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: messages.pages.classesTitle };

const p = messages.pages;

export default async function ClassesPage() {
  await requireUser(STAFF_ROLES);
  const supabase = await createSupabaseServerClient();

  // RLS: o'qituvchi — o'z sinflari; admin/owner — tashkilotdagi barcha sinflar.
  const { data: classes, error } = await supabase
    .from("classes")
    .select("id, name, grade, academic_year, class_students(student_id, profiles(id, full_name))")
    .order("name");
  if (error) throw new Error(`classes: ${error.code}`);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={p.classesTitle} description={p.classesSubtitle} />
      {!classes?.length ? (
        <EmptyState icon={Users} title={messages.teacher.noClasses} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {classes.map((c) => {
            const names = c.class_students
              .map((cs) => cs.profiles?.full_name)
              .filter((n): n is string => Boolean(n))
              .sort((a, b) => a.localeCompare(b, "uz"));
            return (
              <Card key={c.id} className="transition-shadow hover:shadow-md">
                <CardHeader>
                  <CardTitle className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <Users className="text-primary size-4" aria-hidden />
                      {c.name}
                    </span>
                    <Badge variant="primary">
                      {names.length} {messages.teacher.students}
                    </Badge>
                  </CardTitle>
                  <CardDescription>{c.academic_year}</CardDescription>
                </CardHeader>
                <CardContent>
                  {names.length === 0 ? (
                    <p className="text-muted-foreground text-sm">{messages.teacher.noStudents}</p>
                  ) : (
                    <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto text-sm">
                      {names.map((n, i) => (
                        <li key={`${n}-${i}`} className="truncate">
                          {n}
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
