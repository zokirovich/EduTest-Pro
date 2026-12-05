import { ClipboardList } from "lucide-react";
import type { Metadata } from "next";

import { EmptyState } from "@/components/empty-state";
import { ExamStatusBadge } from "@/components/exam-status-badge";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requireUser } from "@/lib/auth/guard";
import { STAFF_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/time";

export const metadata: Metadata = { title: messages.pages.examsTitle };

const p = messages.pages;

export default async function ExamsPage() {
  await requireUser(STAFF_ROLES);
  const supabase = await createSupabaseServerClient();

  const { data: exams, error } = await supabase
    .from("exams")
    .select("id, title, status, start_at, end_at, duration_minutes, question_count")
    .is("deleted_at", null)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`exams: ${error.code}`);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={p.examsTitle} description={p.examsSubtitle} />
      {!exams?.length ? (
        <EmptyState icon={ClipboardList} title={p.noExamsTitle} description={p.noExamsHint} />
      ) : (
        <Card className="py-2">
          <CardContent className="px-2">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{p.colTitle}</TableHead>
                  <TableHead>{p.colStatus}</TableHead>
                  <TableHead>{p.colWindow}</TableHead>
                  <TableHead>{p.colDuration}</TableHead>
                  <TableHead>{p.colQuestions}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {exams.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="font-medium">{e.title}</TableCell>
                    <TableCell>
                      <ExamStatusBadge status={e.status} />
                    </TableCell>
                    <TableCell className="text-muted-foreground whitespace-nowrap">
                      {e.start_at ? formatDateTime(e.start_at) : "—"}
                      {e.end_at ? ` – ${formatDateTime(e.end_at)}` : ""}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {messages.dashboard.minutes.replace("{n}", String(e.duration_minutes))}
                    </TableCell>
                    <TableCell>{e.question_count}</TableCell>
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
