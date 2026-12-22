import { z } from "zod";

/*
 * Natijalar paneli: URL parametrlari (qo'lda o'zgartirilsa ham sahifa yiqilmaydi — noto'g'ri qiymat
 * standartga tushadi) va server javoblari uchun sxemalar. To'g'ri javob kaliti bu yerda faqat
 * o'qituvchi ko'rinishlarida (batafsil, tahlil) bor — o'quvchi kodiga import qilinmaydi.
 */

export const RESULT_SORTS = [
  "n",
  "student",
  "class",
  "exam",
  "correct",
  "wrong",
  "unanswered",
  "score",
  "percent",
  "time",
  "submitted",
] as const;
export type ResultSort = (typeof RESULT_SORTS)[number];

export const RESULT_STATUSES = ["all", "passed", "failed", "expired"] as const;
export type ResultStatus = (typeof RESULT_STATUSES)[number];

export const RESULTS_PAGE_SIZES = [20, 50, 100] as const;
export const RESULTS_PAGE_SIZE = 20;
/** Eksport bazadan shuncha qatordan bo'lib olinadi (stream/chunk). */
export const RESULTS_EXPORT_CHUNK = 1000;
/** XLSX/CSV uchun yuqori chegara (xotira himoyasi). */
export const RESULTS_EXPORT_MAX = 50_000;
/** PDF hisobot — o'qiladigan hujjat; undan ko'pi uchun Excel/CSV. */
export const RESULTS_PDF_MAX = 2_000;

export const resultsParamsSchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  exam: z.guid().optional().catch(undefined),
  class: z.guid().optional().catch(undefined),
  status: z.enum(RESULT_STATUSES).optional().catch(undefined),
  sort: z.enum(RESULT_SORTS).optional().catch(undefined),
  dir: z.enum(["asc", "desc"]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(100_000).optional().catch(undefined),
  size: z.coerce
    .number()
    .int()
    .refine((v) => (RESULTS_PAGE_SIZES as readonly number[]).includes(v))
    .optional()
    .catch(undefined),
});
export type ResultsParams = z.output<typeof resultsParamsSchema>;

export type ResultsFilters = {
  q?: string;
  examId?: string;
  classId?: string;
  status?: ResultStatus;
  sort?: ResultSort;
  dir?: "asc" | "desc";
};

export function filtersFromParams(p: ResultsParams): ResultsFilters {
  return {
    q: p.q || undefined,
    examId: p.exam,
    classId: p.class,
    status: p.status,
    sort: p.sort,
    dir: p.dir,
  };
}

/** URL'ga qaytarish (bo'sh/standart qiymatlar tashlanadi). */
export function paramsToQuery(p: ResultsParams): Record<string, string | undefined> {
  return {
    q: p.q || undefined,
    exam: p.exam,
    class: p.class,
    status: p.status && p.status !== "all" ? p.status : undefined,
    sort: p.sort,
    dir: p.dir,
    size: p.size && p.size !== RESULTS_PAGE_SIZE ? String(p.size) : undefined,
  };
}

const num = z.coerce.number();
const numOrNull = z.coerce.number().nullable();

export const resultRowSchema = z.object({
  n: num,
  attemptId: z.string(),
  studentId: z.string(),
  examId: z.string(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  fullName: z.string(),
  login: z.string(),
  classId: z.string().nullable(),
  className: z.string().nullable(),
  examTitle: z.string(),
  attemptNo: num,
  correct: num,
  wrong: num,
  unanswered: num,
  total: num,
  score: num,
  maxScore: num,
  percent: num,
  passed: z.boolean(),
  autoSubmitted: z.boolean(),
  timeSpentSeconds: num,
  submittedAt: z.string(),
});
export type ResultRow = z.infer<typeof resultRowSchema>;

export const resultsStatsSchema = z.object({
  count: num,
  passed: num,
  minScore: numOrNull,
  maxScore: numOrNull,
  avgScore: numOrNull,
  minPercent: numOrNull,
  maxPercent: numOrNull,
  avgPercent: numOrNull,
  avgTimeSeconds: numOrNull,
});
export type ResultsStats = z.infer<typeof resultsStatsSchema>;

export const resultsListSchema = z.object({
  page: num,
  pageSize: num,
  sort: z.enum(RESULT_SORTS),
  dir: z.enum(["asc", "desc"]),
  total: num,
  stats: resultsStatsSchema,
  rows: z.array(resultRowSchema),
});
export type ResultsList = z.infer<typeof resultsListSchema>;

export const resultFiltersOptionsSchema = z.object({
  exams: z.array(z.object({ id: z.string(), title: z.string(), status: z.string() })),
  classes: z.array(z.object({ id: z.string(), name: z.string(), academicYear: z.string() })),
});
export type ResultFilterOptions = z.infer<typeof resultFiltersOptionsSchema>;

const optionSchema = z.object({ id: z.string(), label: z.string(), text: z.string() });

export const attemptDetailSchema = z.object({
  attemptId: z.string(),
  attemptNo: num,
  status: z.string(),
  startedAt: z.string(),
  deadlineAt: z.string(),
  submittedAt: z.string().nullable(),
  autoSubmitted: z.boolean(),
  focusLostCount: num,
  antiCheat: z.boolean(),
  examId: z.string(),
  examTitle: z.string(),
  studentId: z.string(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  fullName: z.string(),
  login: z.string(),
  className: z.string().nullable(),
  result: z
    .object({
      score: num,
      maxScore: num,
      percent: num,
      passed: z.boolean(),
      correct: num,
      wrong: num,
      unanswered: num,
      total: num,
      timeSpentSeconds: num,
    })
    .nullable(),
  items: z.array(
    z.object({
      position: num,
      questionId: z.string(),
      text: z.string(),
      points: num,
      options: z.array(optionSchema),
      selectedOptionId: z.string().nullable(),
      correctOptionId: z.string().nullable(),
      isCorrect: z.boolean().nullable(),
      awardedPoints: numOrNull,
      answeredAt: z.string().nullable(),
      timeSpentSeconds: num,
      explanation: z.string().nullable(),
    }),
  ),
});
export type AttemptDetail = z.infer<typeof attemptDetailSchema>;

export const itemAnalysisSchema = z.object({
  examId: z.string(),
  examTitle: z.string(),
  attempts: num,
  groupSize: num,
  avgPercent: numOrNull,
  items: z.array(
    z.object({
      questionId: z.string(),
      text: z.string(),
      responses: num,
      correct: num,
      unanswered: num,
      difficulty: num,
      discrimination: numOrNull,
      upperCount: num,
      lowerCount: num,
      avgTimeSeconds: numOrNull,
      correctOptionId: z.string().nullable(),
      options: z.array(
        z.object({
          id: z.string(),
          label: z.string(),
          text: z.string(),
          count: num,
          upper: num,
          lower: num,
        }),
      ),
    }),
  ),
});
export type ItemAnalysis = z.infer<typeof itemAnalysisSchema>;
export type ItemAnalysisItem = ItemAnalysis["items"][number];
