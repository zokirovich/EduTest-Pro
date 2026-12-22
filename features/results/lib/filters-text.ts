import { messages } from "@/lib/i18n";

import type { ResultFilterOptions, ResultsFilters, ResultSort } from "../schemas";

const rm = messages.results;

export const SORT_LABELS: Record<ResultSort, string> = {
  n: rm.colN,
  student: `${rm.colLastName}, ${rm.colFirstName}`,
  class: rm.colClass,
  exam: rm.colExam,
  correct: rm.colCorrect,
  wrong: rm.colWrong,
  unanswered: rm.colUnanswered,
  score: rm.colScore,
  percent: rm.colPercent,
  time: rm.colTime,
  submitted: rm.colSubmitted,
};

const STATUS_LABELS = {
  passed: rm.statusPassed,
  failed: rm.statusFailed,
  expired: rm.statusExpired,
} as const;

/** Hisobot sarlavhasi uchun: qo'llangan filtrlar odam o'qiy oladigan ko'rinishda. */
export function describeFilters(filters: ResultsFilters, options: ResultFilterOptions): string[] {
  const out: string[] = [];
  if (filters.q) out.push(`${messages.common.search}: "${filters.q}"`);
  if (filters.examId) {
    const exam = options.exams.find((e) => e.id === filters.examId);
    out.push(`${rm.filterExam}: ${exam?.title ?? "—"}`);
  }
  if (filters.classId) {
    const cls = options.classes.find((c) => c.id === filters.classId);
    out.push(`${rm.filterClass}: ${cls ? `${cls.name} (${cls.academicYear})` : "—"}`);
  }
  if (filters.status && filters.status !== "all")
    out.push(`${rm.filterStatus}: ${STATUS_LABELS[filters.status]}`);
  if (filters.sort && filters.sort !== "submitted") {
    const dir = filters.dir === "asc" ? rm.sortedAsc : rm.sortedDesc;
    out.push(`${SORT_LABELS[filters.sort]} — ${dir}`);
  }
  return out;
}
