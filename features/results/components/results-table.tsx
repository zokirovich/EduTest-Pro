import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDuration as formatDurationWords } from "@/features/exam-taking/lib/result";
import { messages, t } from "@/lib/i18n";
import { formatDateTime, formatDuration } from "@/lib/time";
import { cn } from "@/lib/utils";

import { SORT_LABELS } from "../lib/filters-text";
import { sortHref } from "../lib/sort";
import type { ResultRow, ResultSort } from "../schemas";

const rm = messages.results;

function SortHead({
  column,
  label,
  base,
  current,
  className,
}: {
  column: ResultSort;
  label: string;
  base: Record<string, string | undefined>;
  current: { sort: ResultSort; dir: "asc" | "desc" };
  className?: string;
}) {
  const active = current.sort === column;
  const Icon = !active ? ArrowUpDown : current.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <TableHead
      className={className}
      aria-sort={active ? (current.dir === "asc" ? "ascending" : "descending") : "none"}
    >
      <Link
        href={sortHref(base, column, current)}
        className={cn(
          "hover:text-foreground inline-flex min-h-8 items-center gap-1 rounded-md focus-visible:outline-2",
          active && "text-foreground",
        )}
        title={t("results.sortBy", { column: SORT_LABELS[column] })}
        data-testid={`sort-${column}`}
      >
        {label}
        <Icon className="size-3.5" aria-hidden />
      </Link>
    </TableHead>
  );
}

const num = (v: number) => String(Math.round(v * 100) / 100);

export function ResultsTable({
  rows,
  base,
  current,
}: {
  rows: readonly ResultRow[];
  base: Record<string, string | undefined>;
  current: { sort: ResultSort; dir: "asc" | "desc" };
}) {
  const head = (column: ResultSort, label: string, className?: string) => (
    <SortHead column={column} label={label} base={base} current={current} className={className} />
  );
  return (
    <Table data-testid="results-table">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="w-12 text-right">{rm.colN}</TableHead>
          {head("student", rm.colLastName)}
          <TableHead>{rm.colFirstName}</TableHead>
          {head("class", rm.colClass)}
          {head("exam", rm.colExam)}
          {head("correct", rm.colCorrect, "text-right")}
          {head("wrong", rm.colWrong, "text-right")}
          {head("unanswered", rm.colUnanswered, "text-right")}
          {head("score", rm.colScore, "text-right")}
          {head("percent", rm.colPercent, "text-right")}
          {head("time", rm.colTime, "text-right")}
          {head("submitted", rm.colSubmitted)}
          <TableHead>{rm.colStatus}</TableHead>
          <TableHead className="w-10">
            <span className="sr-only">{rm.open}</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => {
          const hasParts = Boolean(r.lastName || r.firstName);
          return (
            <TableRow key={r.attemptId} data-testid="result-row" data-attempt-id={r.attemptId}>
              <TableCell
                className="text-muted-foreground text-right tabular-nums"
                data-testid="result-n"
              >
                {r.n}
              </TableCell>
              <TableCell className="font-medium" data-testid="result-last-name">
                <Link href={`/teacher/results/${r.attemptId}`} className="hover:underline">
                  {hasParts ? r.lastName : r.fullName}
                </Link>
              </TableCell>
              <TableCell data-testid="result-first-name">{hasParts ? r.firstName : ""}</TableCell>
              <TableCell className="whitespace-nowrap" data-testid="result-class">
                {r.className ?? "—"}
              </TableCell>
              <TableCell
                className="max-w-56 truncate"
                title={r.examTitle}
                data-testid="result-exam"
              >
                {r.examTitle}
              </TableCell>
              <TableCell
                className="text-success text-right tabular-nums"
                data-testid="result-correct"
              >
                {r.correct}
              </TableCell>
              <TableCell
                className="text-destructive text-right tabular-nums"
                data-testid="result-wrong"
              >
                {r.wrong}
              </TableCell>
              <TableCell
                className="text-muted-foreground text-right tabular-nums"
                data-testid="result-unanswered"
              >
                {r.unanswered}
              </TableCell>
              <TableCell
                className="text-right whitespace-nowrap tabular-nums"
                data-testid="result-score"
              >
                {num(r.score)} / {num(r.maxScore)}
              </TableCell>
              <TableCell
                className="text-right font-semibold tabular-nums"
                data-testid="result-percent"
              >
                {r.percent.toFixed(1)}%
              </TableCell>
              <TableCell
                className="text-right whitespace-nowrap tabular-nums"
                title={formatDurationWords(r.timeSpentSeconds)}
                data-testid="result-time"
              >
                {formatDuration(r.timeSpentSeconds * 1000)}
              </TableCell>
              <TableCell
                className="text-muted-foreground whitespace-nowrap"
                data-testid="result-submitted"
              >
                {formatDateTime(r.submittedAt)}
              </TableCell>
              <TableCell data-testid="result-status">
                <div className="flex flex-wrap gap-1">
                  <Badge variant={r.passed ? "success" : "danger"}>
                    {r.passed ? rm.statusPassed : rm.statusFailed}
                  </Badge>
                  {r.autoSubmitted ? (
                    <Badge variant="warning" data-testid="result-auto">
                      {rm.statusExpired}
                    </Badge>
                  ) : null}
                </div>
              </TableCell>
              <TableCell>
                <Link
                  href={`/teacher/results/${r.attemptId}`}
                  className="text-muted-foreground hover:bg-muted hover:text-foreground inline-flex size-8 items-center justify-center rounded-md"
                  aria-label={`${rm.open}: ${r.fullName}`}
                  data-testid="result-open"
                >
                  <ChevronRight className="size-4" aria-hidden />
                </Link>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
