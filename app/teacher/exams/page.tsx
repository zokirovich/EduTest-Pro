import { CheckCircle2, ClipboardList, Plus, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { EmptyState } from "@/components/empty-state";
import { ExamStatusBadge } from "@/components/exam-status-badge";
import { PageHeader } from "@/components/page-header";
import { Pagination, pageHref } from "@/components/pagination";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EXAM_STATUSES, examListParamsSchema } from "@/features/exams/schemas";
import { EXAMS_PAGE_SIZE, listExams } from "@/features/exams/server/queries";
import { requireUser } from "@/lib/auth/guard";
import { STAFF_ROLES } from "@/lib/auth/types";
import { messages, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/lib/time";

export const metadata: Metadata = { title: messages.exams.title };

const em = messages.exams;

export default async function ExamsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireUser(STAFF_ROLES);
  const sp = await searchParams;
  const f = examListParamsSchema.parse(sp);
  const page = f.page ?? 1;
  const list = await listExams({ q: f.q, status: f.status, page });
  const all = Object.values(list.counts).reduce((a, b) => a + b, 0);
  const saved = sp.saved === "deleted" ? em.deleted : undefined;

  const tabs: { key: string | undefined; label: string; n: number }[] = [
    { key: undefined, label: messages.common.all, n: all },
    ...EXAM_STATUSES.map((s) => ({
      key: s,
      label: messages.status.exam[s],
      n: list.counts[s] ?? 0,
    })),
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={em.title}
        description={em.subtitle}
        actions={
          <Button asChild>
            <Link href="/teacher/exams/new" data-testid="exam-new">
              <Plus aria-hidden />
              {em.newExam}
            </Link>
          </Button>
        }
      />

      {saved ? (
        <Alert variant="success" className="flex items-center gap-2" data-testid="exams-saved">
          <CheckCircle2 className="text-success size-4" aria-hidden />
          {saved}
        </Alert>
      ) : null}

      <nav
        className="flex flex-wrap gap-2"
        aria-label={em.allStatuses}
        data-testid="exam-status-tabs"
      >
        {tabs.map((tab) => {
          const active = tab.key === f.status;
          return (
            <Link
              key={tab.key ?? "all"}
              href={pageHref("/teacher/exams", { q: f.q, status: tab.key }, 1)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "rounded-full border px-3 py-1 text-sm transition-colors",
                active ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
              )}
            >
              {tab.label} <span className="opacity-70">{tab.n}</span>
            </Link>
          );
        })}
      </nav>

      <form className="flex gap-2" role="search" action="/teacher/exams">
        {f.status ? <input type="hidden" name="status" value={f.status} /> : null}
        <label htmlFor="exam-search" className="sr-only">
          {messages.common.search}
        </label>
        <Input
          id="exam-search"
          name="q"
          defaultValue={f.q ?? ""}
          placeholder={em.searchPlaceholder}
          maxLength={100}
        />
        <Button type="submit" variant="outline">
          <Search aria-hidden />
          {messages.common.search}
        </Button>
      </form>

      {list.total === 0 ? (
        f.q || f.status ? (
          <EmptyState
            icon={Search}
            title={messages.common.noResults}
            description={messages.common.noResultsHint}
          />
        ) : (
          <EmptyState icon={ClipboardList} title={em.empty} description={em.emptyHint} />
        )
      ) : (
        <Card className="py-2">
          <CardContent className="px-2">
            <Table data-testid="exams-table">
              <TableHeader>
                <TableRow>
                  <TableHead>{em.colTitle}</TableHead>
                  <TableHead>{em.colStatus}</TableHead>
                  <TableHead className="hidden md:table-cell">{em.colWindow}</TableHead>
                  <TableHead className="hidden sm:table-cell">{em.colQuestions}</TableHead>
                  <TableHead className="hidden lg:table-cell">{em.colAssigned}</TableHead>
                  <TableHead className="hidden text-right lg:table-cell">
                    {em.colAttempts}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.rows.map((e) => (
                  <TableRow key={e.id} data-testid="exam-row">
                    <TableCell className="font-medium">
                      <Link href={`/teacher/exams/${e.id}`} className="hover:underline">
                        {e.title}
                      </Link>
                      {e.bankTitle ? (
                        <div className="text-muted-foreground text-xs">{e.bankTitle}</div>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <ExamStatusBadge status={e.status} />
                    </TableCell>
                    <TableCell className="hidden text-sm md:table-cell">
                      {e.startAt && e.endAt ? (
                        <>
                          {formatDateTime(e.startAt)}
                          <span className="text-muted-foreground"> — </span>
                          {formatDateTime(e.endAt)}
                        </>
                      ) : (
                        <span className="text-muted-foreground">{em.noWindow}</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden text-sm sm:table-cell">
                      {e.questionCount} · {e.totalPoints} ball ·{" "}
                      {t("exams.minutes", { n: e.durationMinutes })}
                    </TableCell>
                    <TableCell className="hidden text-sm lg:table-cell">
                      {[
                        e.classes.join(", "),
                        e.studentCount ? t("exams.students", { n: e.studentCount }) : "",
                      ]
                        .filter(Boolean)
                        .join(" + ") || "—"}
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums lg:table-cell">
                      {e.attempts}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <Pagination
        page={page}
        pageSize={EXAMS_PAGE_SIZE}
        total={list.total}
        basePath="/teacher/exams"
        params={{ q: f.q, status: f.status }}
      />
    </div>
  );
}
