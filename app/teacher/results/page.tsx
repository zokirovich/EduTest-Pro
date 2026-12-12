import { Trophy } from "lucide-react";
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
import { requireUser } from "@/lib/auth/guard";
import { STAFF_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatDuration } from "@/features/exam-taking/lib/result";
import { formatDateTime } from "@/lib/time";

export const metadata: Metadata = { title: messages.pages.resultsTitle };

const p = messages.pages;
const d = messages.dashboard;

export default async function ResultsPage() {
  await requireUser(STAFF_ROLES);
  const supabase = await createSupabaseServerClient();

  // RLS: faqat o'z imtihonlari natijalari (admin — tashkilot).
  const { data: results, error } = await supabase
    .from("exam_results")
    .select(
      "id, score, max_score, percent, passed, graded_at, correct_count, total_count, time_spent_seconds, auto_submitted, exams(title), profiles(full_name)",
    )
    .order("graded_at", { ascending: false })
    .limit(100);
  if (error) throw new Error(`exam_results: ${error.code}`);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={p.resultsTitle} description={p.resultsSubtitle} />
      {!results?.length ? (
        <EmptyState icon={Trophy} title={p.noResultsTitle} description={p.noResultsHint} />
      ) : (
        <Card className="py-2">
          <CardContent className="px-2">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{p.colStudent}</TableHead>
                  <TableHead>{p.colExam}</TableHead>
                  <TableHead>{p.colScore}</TableHead>
                  <TableHead>{p.colCounts}</TableHead>
                  <TableHead>{p.colPercent}</TableHead>
                  <TableHead>{p.colTimeSpent}</TableHead>
                  <TableHead>{p.colDate}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {results.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-medium">{r.profiles?.full_name ?? "—"}</TableCell>
                    <TableCell>{r.exams?.title ?? "—"}</TableCell>
                    <TableCell className="tabular-nums">
                      {r.score} / {r.max_score}
                    </TableCell>
                    <TableCell className="tabular-nums" data-testid="result-counts">
                      {r.correct_count} / {r.total_count}
                    </TableCell>
                    <TableCell>
                      <Badge variant={r.passed ? "success" : "danger"}>
                        {Number(r.percent).toFixed(1)}% · {r.passed ? d.passed : d.failed}
                      </Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {formatDuration(r.time_spent_seconds)}
                      {r.auto_submitted ? (
                        <Badge variant="warning" className="ml-2" data-testid="result-auto">
                          {p.autoSubmittedBadge}
                        </Badge>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-muted-foreground whitespace-nowrap">
                      {formatDateTime(r.graded_at)}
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
