import { CalendarClock, ClipboardList } from "lucide-react";
import type { Metadata } from "next";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/guard";
import { messages } from "@/lib/i18n";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/time";

export const metadata: Metadata = { title: messages.student.title };

const m = messages.student;

export default async function StudentPage() {
  const user = await requireUser(["student"]);
  const supabase = await createSupabaseServerClient();

  // RLS: o'quvchi faqat o'z sinfini va o'ziga tayinlangan (qoralama bo'lmagan) imtihonlarni ko'radi.
  const [{ data: classes }, { data: exams, error }] = await Promise.all([
    supabase.from("classes").select("id, name, academic_year").order("name"),
    supabase
      .from("exams")
      .select("id, title, status, start_at, end_at, duration_minutes")
      .order("start_at", { ascending: true, nullsFirst: false }),
  ]);
  if (error) throw new Error(`exams: ${error.code}`);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight" data-testid="student-title">
          {m.greeting.replace("{name}", user.fullName)}
        </h1>
        {classes?.length ? (
          <p className="text-muted-foreground">
            {m.myClass}: {classes.map((c) => c.name).join(", ")}
          </p>
        ) : null}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ClipboardList className="text-primary size-4" aria-hidden />
            {m.exams}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {!exams?.length ? (
            <p className="text-muted-foreground text-sm">{m.noExams}</p>
          ) : (
            <ul className="flex flex-col divide-y">
              {exams.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div>
                    <p className="font-medium">{e.title}</p>
                    <p className="text-muted-foreground flex items-center gap-1 text-xs">
                      <CalendarClock className="size-3" aria-hidden />
                      {e.start_at ? formatDateTime(e.start_at) : "—"}
                      {e.end_at ? ` – ${formatDateTime(e.end_at)}` : ""} ·{" "}
                      {m.duration.replace("{minutes}", String(e.duration_minutes))}
                    </p>
                  </div>
                  <span className="bg-accent rounded-full px-2.5 py-0.5 text-xs font-medium">
                    {m.status[e.status]}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
