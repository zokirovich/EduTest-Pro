import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";

type ServerClient = Awaited<ReturnType<typeof createSupabaseServerClient>>;

import {
  attemptDetailSchema,
  itemAnalysisSchema,
  RESULTS_EXPORT_CHUNK,
  RESULTS_PAGE_SIZE,
  resultFiltersOptionsSchema,
  resultsListSchema,
  type AttemptDetail,
  type ItemAnalysis,
  type ResultFilterOptions,
  type ResultRow,
  type ResultsFilters,
  type ResultsList,
  type ResultsStats,
} from "../schemas";

/*
 * Hammasi o'qituvchining O'Z sessiyasi bilan: bazadagi funksiyalar private.can_manage_exam bilan
 * tekshiradi — o'qituvchi faqat o'z imtihonlarini, admin/owner — tashkilotnikini ko'radi.
 */

function rpcParams(filters: ResultsFilters, page: number, pageSize: number) {
  return {
    q: filters.q ?? null,
    examId: filters.examId ?? null,
    classId: filters.classId ?? null,
    status: filters.status ?? "all",
    sort: filters.sort ?? "submitted",
    dir: filters.dir ?? "desc",
    page,
    pageSize,
  };
}

export async function listResults(
  filters: ResultsFilters,
  { page = 1, pageSize = RESULTS_PAGE_SIZE }: { page?: number; pageSize?: number } = {},
  client?: ServerClient,
): Promise<ResultsList> {
  const supabase = client ?? (await createSupabaseServerClient());
  const { data, error } = await supabase.rpc("teacher_results", {
    p_params: rpcParams(filters, page, pageSize),
  });
  if (error) throw new Error(`teacher_results: ${error.code} ${error.message}`);
  return resultsListSchema.parse(data);
}

/**
 * Eksport uchun: natijalarni bo'laklab (RESULTS_EXPORT_CHUNK qatordan) o'qiydi — katta ro'yxat
 * bitta so'rov bilan xotiraga olinmaydi. Har bo'lak bilan jami va statistika ham qaytadi.
 * Mijoz (sessiya) oldindan yaratiladi: oqim (stream) davomida so'rov konteksti tashqarisida ham ishlaydi.
 */
export async function* iterateResults(
  filters: ResultsFilters,
  limit: number,
): AsyncGenerator<{ rows: ResultRow[]; total: number; stats: ResultsStats }> {
  const client = await createSupabaseServerClient();
  let read = 0;
  for (let page = 1; read < limit; page++) {
    const chunk = await listResults(filters, { page, pageSize: RESULTS_EXPORT_CHUNK }, client);
    const rows = chunk.rows.slice(0, limit - read);
    read += rows.length;
    yield { rows, total: chunk.total, stats: chunk.stats };
    if (chunk.rows.length < RESULTS_EXPORT_CHUNK) break;
  }
}

export async function resultFilterOptions(): Promise<ResultFilterOptions> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("teacher_results_filters");
  if (error) throw new Error(`teacher_results_filters: ${error.code} ${error.message}`);
  return resultFiltersOptionsSchema.parse(data ?? { exams: [], classes: [] });
}

/** Begona yoki mavjud bo'lmagan urinish → null (sahifa 404 ko'rsatadi). */
export async function attemptDetail(attemptId: string): Promise<AttemptDetail | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("teacher_attempt_detail", { p_attempt: attemptId });
  if (error) {
    if (error.hint === "attempt_not_found") return null;
    throw new Error(`teacher_attempt_detail: ${error.code} ${error.message}`);
  }
  return attemptDetailSchema.parse(data);
}

export async function itemAnalysis(examId: string): Promise<ItemAnalysis | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("exam_item_analysis", { p_exam: examId });
  if (error) {
    if (error.hint === "exam_not_found") return null;
    throw new Error(`exam_item_analysis: ${error.code} ${error.message}`);
  }
  return itemAnalysisSchema.parse(data);
}
