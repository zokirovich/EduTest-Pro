import "server-only";

import { z } from "zod";

import { createSupabaseServerClient } from "@/lib/supabase/server";

import type { ColumnMapping } from "../import/table-parser";
import type { Issue, QuestionPayload, Severity } from "../import/types";

export const BANKS_PAGE_SIZE = 20;
export const QUESTIONS_PAGE_SIZE = 25;

const bankRow = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  subject: z.string().nullable(),
  ownerName: z.string().nullable(),
  questions: z.coerce.number(),
  updatedAt: z.string(),
});
export type BankRow = z.infer<typeof bankRow>;
const bankList = z.object({ total: z.coerce.number(), rows: z.array(bankRow) });

/** Banklar (RLS: o'qituvchi — o'ziniki, admin — tashkilotdagi barchasi). */
export async function listBanks(params: { q?: string; page?: number }) {
  const supabase = await createSupabaseServerClient();
  const page = params.page ?? 1;
  const { data, error } = await supabase.rpc("list_banks", {
    p_search: params.q ?? undefined,
    p_limit: BANKS_PAGE_SIZE,
    p_offset: (page - 1) * BANKS_PAGE_SIZE,
  });
  if (error) throw new Error(`list_banks: ${error.code} ${error.message}`);
  return bankList.parse(data);
}

export type BankDetail = {
  id: string;
  title: string;
  description: string | null;
  subject: string | null;
  organizationId: string;
};

export async function getBank(bankId: string): Promise<BankDetail | null> {
  if (!z.guid().safeParse(bankId).success) return null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("question_banks")
    .select("id, title, description, organization_id, subjects(name)")
    .eq("id", bankId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new Error(`question_banks: ${error.code} ${error.message}`);
  if (!data) return null;
  const subj = Array.isArray(data.subjects) ? data.subjects[0] : data.subjects;
  return {
    id: data.id,
    title: data.title,
    description: data.description,
    subject: subj?.name ?? null,
    organizationId: data.organization_id,
  };
}

const questionRow = z.object({
  id: z.string(),
  type: z.enum(["mcq", "true_false"]),
  difficulty: z.enum(["easy", "medium", "hard"]),
  text: z.string(),
  subject: z.string().nullable(),
  topic: z.string().nullable(),
  points: z.coerce.number(),
  inUse: z.boolean(),
  options: z.array(z.string()),
  correct: z.number().nullable(),
});
export type QuestionRow = z.infer<typeof questionRow>;
const questionList = z.object({
  total: z.coerce.number(),
  topics: z.array(z.string()),
  rows: z.array(questionRow),
});
export type QuestionList = z.infer<typeof questionList>;

export async function listQuestions(
  bankId: string,
  filters: { q?: string; type?: string; difficulty?: string; topic?: string; page?: number },
  pageSize = QUESTIONS_PAGE_SIZE,
): Promise<QuestionList> {
  const supabase = await createSupabaseServerClient();
  const page = filters.page ?? 1;
  const { data, error } = await supabase.rpc("list_questions", {
    p_bank: bankId,
    p_search: filters.q ?? undefined,
    p_type: filters.type ?? undefined,
    p_difficulty: filters.difficulty ?? undefined,
    p_topic: filters.topic ?? undefined,
    p_limit: pageSize,
    p_offset: (page - 1) * pageSize,
  });
  if (error) throw new Error(`list_questions: ${error.code} ${error.message}`);
  return questionList.parse(data);
}

export async function getQuestion(bankId: string, questionId: string): Promise<QuestionRow | null> {
  if (!z.guid().safeParse(questionId).success) return null;
  const supabase = await createSupabaseServerClient();
  const { data: q, error } = await supabase
    .from("questions")
    .select(
      "id, type, difficulty, text, subject, topic, points, question_answer_keys(correct_option_id)",
    )
    .eq("id", questionId)
    .eq("bank_id", bankId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new Error(`questions: ${error.code} ${error.message}`);
  if (!q) return null;
  const [{ data: opts }, { data: inUse }] = await Promise.all([
    supabase
      .from("question_options")
      .select("id, position, text")
      .eq("question_id", questionId)
      .order("position"),
    // RLS'dan mustaqil: savolni boshqa o'qituvchi imtihonida ishlatgan bo'lsa ham aniqlanadi
    supabase.rpc("question_in_use", { p_question: questionId }),
  ]);
  const key = Array.isArray(q.question_answer_keys)
    ? q.question_answer_keys[0]
    : q.question_answer_keys;
  const correctIdx = (opts ?? []).findIndex((o) => o.id === key?.correct_option_id);
  return {
    id: q.id,
    type: q.type,
    difficulty: q.difficulty,
    text: q.text,
    subject: q.subject,
    topic: q.topic,
    points: Number(q.points),
    inUse: Boolean(inUse),
    options: (opts ?? []).map((o) => o.text),
    correct: correctIdx >= 0 ? correctIdx : null,
  };
}

/* ------------------------------------------------------------------ */
/* Import                                                              */
/* ------------------------------------------------------------------ */

export type ImportPhase =
  | "uploaded"
  | "parsing"
  | "ocr_required"
  | "ocr_processing"
  | "ready"
  | "committing"
  | "completed"
  | "failed"
  | "cancelled";

export type ImportMeta = {
  mode?: "text" | "table" | "ocr_required";
  header?: string[];
  sample?: string[][];
  mapping?: ColumnMapping;
  problems?: string[];
  pages?: number;
  counts?: { ok: number; warning: number; error: number };
  ocr?: { provider: string; pages: number };
};

export type ImportJob = {
  id: string;
  bankId: string;
  fileName: string;
  fileKind: string | null;
  phase: ImportPhase;
  error: string | null;
  meta: ImportMeta;
  defaults: Record<string, unknown>;
  ocrProgress: number | null;
  total: number;
  imported: number;
  skipped: number;
  createdAt: string;
};

export type ImportItem = {
  id: string;
  rowNo: number;
  source: string;
  status: "pending" | "imported" | "failed" | "skipped";
  severity: Severity;
  issues: Issue[];
  payload: QuestionPayload;
  error: string | null;
};

type JobRow = {
  id: string;
  bank_id: string;
  source_filename: string;
  file_kind: string | null;
  phase: string;
  error: string | null;
  meta: unknown;
  defaults: unknown;
  ocr_progress: number | null;
  total_items: number;
  imported_items: number;
  failed_items: number;
  created_at: string;
};

export function mapJob(j: JobRow): ImportJob {
  return {
    id: j.id,
    bankId: j.bank_id,
    fileName: j.source_filename,
    fileKind: j.file_kind,
    phase: j.phase as ImportPhase,
    error: j.error,
    meta: (j.meta ?? {}) as ImportMeta,
    defaults: (j.defaults ?? {}) as Record<string, unknown>,
    ocrProgress: j.ocr_progress,
    total: j.total_items,
    imported: j.imported_items,
    skipped: j.failed_items,
    createdAt: j.created_at,
  };
}

const JOB_COLUMNS =
  "id, bank_id, source_filename, file_kind, phase, error, meta, defaults, ocr_progress, total_items, imported_items, failed_items, created_at";

/** Import ishi va uning qatorlari (RLS: faqat ish egasi yoki admin). */
export async function getImportJob(
  bankId: string,
  jobId: string,
): Promise<{ job: ImportJob; items: ImportItem[] } | null> {
  if (!z.guid().safeParse(jobId).success) return null;
  const supabase = await createSupabaseServerClient();
  const { data: job, error } = await supabase
    .from("import_jobs")
    .select(JOB_COLUMNS)
    .eq("id", jobId)
    .eq("bank_id", bankId)
    .maybeSingle();
  if (error) throw new Error(`import_jobs: ${error.code} ${error.message}`);
  if (!job) return null;
  const { data: items, error: itemsError } = await supabase
    .from("import_job_items")
    .select("id, row_no, source, status, severity, issues, payload, error")
    .eq("job_id", jobId)
    .order("row_no")
    .limit(2000);
  if (itemsError) throw new Error(`import_job_items: ${itemsError.code} ${itemsError.message}`);
  return {
    job: mapJob(job),
    items: (items ?? []).map((i) => ({
      id: i.id,
      rowNo: i.row_no,
      source: i.source ?? `${i.row_no}`,
      status: i.status,
      severity: i.severity as Severity,
      issues: (i.issues ?? []) as Issue[],
      payload: i.payload as unknown as QuestionPayload,
      error: i.error,
    })),
  };
}

export async function recentImportJobs(bankId: string, limit = 5): Promise<ImportJob[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("import_jobs")
    .select(JOB_COLUMNS)
    .eq("bank_id", bankId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`import_jobs: ${error.code} ${error.message}`);
  return (data ?? []).map(mapJob);
}
