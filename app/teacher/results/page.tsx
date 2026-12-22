import {
  ChartColumn,
  CheckCircle2,
  FileDown,
  FileSpreadsheet,
  FileText,
  Search,
  Sigma,
  TrendingDown,
  TrendingUp,
  Trophy,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { StatCard } from "@/components/stat-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { ResultsTable } from "@/features/results/components/results-table";
import {
  filtersFromParams,
  paramsToQuery,
  RESULTS_PAGE_SIZE,
  RESULTS_PAGE_SIZES,
  resultsParamsSchema,
} from "@/features/results/schemas";
import { listResults, resultFilterOptions } from "@/features/results/server/queries";
import { requireUser } from "@/lib/auth/guard";
import { STAFF_ROLES } from "@/lib/auth/types";
import { auditAfterResponse } from "@/lib/http/staff-route";
import { messages, t } from "@/lib/i18n";

export const metadata: Metadata = { title: messages.results.title };

const rm = messages.results;
const fmt = (n: number | null) => (n === null ? "—" : String(Math.round(n * 100) / 100));

export default async function ResultsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser(STAFF_ROLES);
  const params = resultsParamsSchema.parse(await searchParams);
  const filters = filtersFromParams(params);
  const page = params.page ?? 1;
  const pageSize = params.size ?? RESULTS_PAGE_SIZE;

  // Ma'lumot o'qituvchining o'z sessiyasi bilan: bazada can_manage_exam (faqat o'z imtihonlari).
  const [list, options] = await Promise.all([
    listResults(filters, { page, pageSize }),
    resultFilterOptions(),
  ]);

  // Natijani ko'rish audit jurnaliga — javob yuborilgandan keyin (sahifa sekinlashmaydi).
  await auditAfterResponse(
    user,
    "results.view",
    {
      filters: {
        q: filters.q ?? null,
        examId: filters.examId ?? null,
        classId: filters.classId ?? null,
        status: filters.status ?? "all",
      },
      page,
      total: list.total,
    },
    { type: "exam_result" },
  );

  const query = paramsToQuery(params);
  const current = { sort: list.sort, dir: list.dir };
  const hasFilters = Boolean(
    params.q || params.exam || params.class || (params.status && params.status !== "all"),
  );
  const exportHref = (format: "xlsx" | "csv" | "pdf") => {
    const sp = new URLSearchParams({ format });
    for (const [k, v] of Object.entries(query)) if (v && k !== "size") sp.set(k, v);
    return `/teacher/results/export?${sp.toString()}`;
  };
  const s = list.stats;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={rm.title}
        description={rm.subtitle}
        actions={
          <>
            {params.exam ? (
              <Button asChild variant="outline">
                <Link
                  href={`/teacher/exams/${params.exam}/analysis`}
                  data-testid="results-analysis"
                >
                  <ChartColumn aria-hidden />
                  {rm.analysis}
                </Link>
              </Button>
            ) : null}
            <div
              className="flex items-center gap-1 rounded-lg border p-1"
              role="group"
              aria-label={rm.exportLabel}
            >
              <span
                className="text-muted-foreground px-2 text-xs font-medium"
                title={rm.exportHint}
              >
                <FileDown className="mr-1 inline size-3.5" aria-hidden />
                {rm.exportLabel}
              </span>
              <Button asChild size="sm" variant="ghost">
                <a href={exportHref("xlsx")} data-testid="export-xlsx" download>
                  <FileSpreadsheet aria-hidden />
                  {rm.exportXlsx}
                </a>
              </Button>
              <Button asChild size="sm" variant="ghost">
                <a href={exportHref("csv")} data-testid="export-csv" download>
                  {rm.exportCsv}
                </a>
              </Button>
              <Button asChild size="sm" variant="ghost">
                <a href={exportHref("pdf")} data-testid="export-pdf" download>
                  <FileText aria-hidden />
                  {rm.exportPdf}
                </a>
              </Button>
            </div>
          </>
        }
      />

      {/* key: URL o'zgarganda (masalan "Tozalash") forma qayta yaratiladi — eski tanlovlar qolmaydi */}
      <form
        key={JSON.stringify(query)}
        className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(12rem,1fr)_auto_auto_auto_auto_auto] lg:items-center"
        role="search"
        action="/teacher/results"
        data-testid="results-filters"
      >
        <label htmlFor="results-q" className="sr-only">
          {messages.common.search}
        </label>
        <Input
          id="results-q"
          name="q"
          defaultValue={params.q ?? ""}
          placeholder={messages.common.searchPlaceholder}
          maxLength={100}
          className="sm:col-span-2 lg:col-span-1"
        />
        <label htmlFor="results-exam" className="sr-only">
          {rm.filterExam}
        </label>
        <NativeSelect
          id="results-exam"
          name="exam"
          defaultValue={params.exam ?? ""}
          className="lg:w-52"
        >
          <option value="">{rm.allExams}</option>
          {options.exams.map((e) => (
            <option key={e.id} value={e.id}>
              {e.title}
            </option>
          ))}
        </NativeSelect>
        <label htmlFor="results-class" className="sr-only">
          {rm.filterClass}
        </label>
        <NativeSelect
          id="results-class"
          name="class"
          defaultValue={params.class ?? ""}
          className="lg:w-40"
        >
          <option value="">{rm.allClasses}</option>
          {options.classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.academicYear})
            </option>
          ))}
        </NativeSelect>
        <label htmlFor="results-status" className="sr-only">
          {rm.filterStatus}
        </label>
        <NativeSelect
          id="results-status"
          name="status"
          defaultValue={params.status ?? "all"}
          className="lg:w-40"
        >
          <option value="all">{rm.statusAll}</option>
          <option value="passed">{rm.statusPassed}</option>
          <option value="failed">{rm.statusFailed}</option>
          <option value="expired">{rm.statusExpired}</option>
        </NativeSelect>
        <label htmlFor="results-size" className="sr-only">
          {rm.pageSize}
        </label>
        <NativeSelect
          id="results-size"
          name="size"
          defaultValue={String(pageSize)}
          className="lg:w-24"
        >
          {RESULTS_PAGE_SIZES.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </NativeSelect>
        {params.sort ? <input type="hidden" name="sort" value={params.sort} /> : null}
        {params.dir ? <input type="hidden" name="dir" value={params.dir} /> : null}
        <div className="flex gap-2">
          <Button
            type="submit"
            variant="outline"
            className="flex-1 sm:flex-none"
            data-testid="results-apply"
          >
            <Search aria-hidden />
            {messages.common.filter}
          </Button>
          {hasFilters ? (
            <Button asChild variant="ghost">
              <Link href="/teacher/results" data-testid="results-reset">
                {messages.common.reset}
              </Link>
            </Button>
          ) : null}
        </div>
      </form>

      <section
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
        aria-label={rm.statCount}
        data-testid="results-stats"
      >
        <StatCard icon={Sigma} label={rm.statCount} value={s.count} testId="stat-count" />
        <StatCard
          icon={Trophy}
          label={rm.statAvg}
          value={fmt(s.avgScore)}
          hint={
            s.avgPercent === null
              ? undefined
              : t("results.statAvgPercent", { percent: fmt(s.avgPercent) })
          }
          testId="stat-avg"
        />
        <StatCard
          icon={TrendingDown}
          tone="danger"
          label={rm.statMin}
          value={fmt(s.minScore)}
          hint={
            s.minPercent === null
              ? undefined
              : t("results.statPercent", { percent: fmt(s.minPercent) })
          }
          testId="stat-min"
        />
        <StatCard
          icon={TrendingUp}
          tone="success"
          label={rm.statMax}
          value={fmt(s.maxScore)}
          hint={
            s.maxPercent === null
              ? undefined
              : t("results.statPercent", { percent: fmt(s.maxPercent) })
          }
          testId="stat-max"
        />
        <StatCard
          icon={CheckCircle2}
          tone="success"
          label={rm.statPassed}
          value={s.passed}
          hint={t("results.statPassedHint", { n: s.count })}
          testId="stat-passed"
        />
      </section>

      {list.total === 0 ? (
        <EmptyState
          icon={Trophy}
          title={hasFilters ? rm.empty : messages.pages.noResultsTitle}
          description={hasFilters ? rm.emptyHint : messages.pages.noResultsHint}
        />
      ) : (
        <>
          <Card className="py-2">
            <CardContent className="px-2">
              <ResultsTable rows={list.rows} base={query} current={current} />
            </CardContent>
          </Card>
          <Pagination
            page={page}
            pageSize={pageSize}
            total={list.total}
            basePath="/teacher/results"
            params={query}
          />
        </>
      )}
    </div>
  );
}
