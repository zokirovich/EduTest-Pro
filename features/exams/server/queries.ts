import "server-only";

import { z } from "zod";

import { createSupabaseServerClient } from "@/lib/supabase/server";

import { ANSWERS_VISIBILITY, EXAM_STATUSES, RESULT_VISIBILITY } from "../schemas";

export const EXAMS_PAGE_SIZE = 20;

const num = z.coerce.number();
const status = z.enum(EXAM_STATUSES);

const examRow = z.object({
  id: z.string(),
  title: z.string(),
  status,
  startAt: z.string().nullable(),
  endAt: z.string().nullable(),
  durationMinutes: num,
  questionCount: num,
  totalPoints: num,
  bankTitle: z.string().nullable(),
  classes: z.array(z.string()),
  studentCount: num,
  attempts: num,
});
export type ExamListRow = z.infer<typeof examRow>;

const examList = z.object({
  total: num,
  counts: z.record(z.string(), num),
  rows: z.array(examRow),
});
export type ExamList = z.infer<typeof examList>;

export async function listExams(filters: {
  q?: string;
  status?: string;
  page?: number;
}): Promise<ExamList> {
  const supabase = await createSupabaseServerClient();
  const page = filters.page ?? 1;
  const { data, error } = await supabase.rpc("list_exams", {
    p_status: filters.status ?? undefined,
    p_search: filters.q ?? undefined,
    p_limit: EXAMS_PAGE_SIZE,
    p_offset: (page - 1) * EXAMS_PAGE_SIZE,
  });
  if (error) throw new Error(`list_exams: ${error.code} ${error.message}`);
  return examList.parse(data);
}

const examDetail = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  status,
  storedStatus: status,
  bankId: z.string(),
  bankTitle: z.string().nullable(),
  bankAvailable: num,
  subjectId: z.string().nullable(),
  subjectName: z.string().nullable(),
  questionCount: num,
  questionPoints: num,
  totalPoints: num,
  durationMinutes: num,
  startAt: z.string().nullable(),
  endAt: z.string().nullable(),
  maxAttempts: num,
  shuffleQuestions: z.boolean(),
  shuffleOptions: z.boolean(),
  antiCheat: z.boolean(),
  passPercent: num,
  resultVisibility: z.enum(RESULT_VISIBILITY),
  answersVisibility: z.enum(ANSWERS_VISIBILITY),
  copiedFrom: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  classes: z.array(z.object({ id: z.string(), name: z.string(), studentCount: num })),
  students: z.array(z.object({ id: z.string(), fullName: z.string(), login: z.string() })),
  assignedStudents: num,
  stats: z.object({
    attempts: num,
    students: num,
    questionsUsed: num,
    minUsed: num.nullable(),
    maxUsed: num.nullable(),
    inProgress: num,
    finished: num,
    autoSubmitted: num,
    focusFlagged: num,
  }),
});
export type ExamDetail = z.infer<typeof examDetail>;

/** RLS ostida: boshqarish huquqi bo'lmasa (yoki o'chirilgan bo'lsa) — null. */
export async function getExam(examId: string): Promise<ExamDetail | null> {
  if (!z.guid().safeParse(examId).success) return null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("get_exam", { p_exam: examId });
  if (error) throw new Error(`get_exam: ${error.code} ${error.message}`);
  return data === null ? null : examDetail.parse(data);
}

const formOptions = z.object({
  banks: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      subjectId: z.string().nullable(),
      available: num,
    }),
  ),
  subjects: z.array(z.object({ id: z.string(), name: z.string() })),
  classes: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      academicYear: z.string(),
      studentIds: z.array(z.string()),
    }),
  ),
  students: z.array(z.object({ id: z.string(), fullName: z.string(), login: z.string() })),
});
export type ExamFormOptions = z.infer<typeof formOptions>;

export async function getExamFormOptions(): Promise<ExamFormOptions> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("exam_form_options");
  if (error) throw new Error(`exam_form_options: ${error.code} ${error.message}`);
  return formOptions.parse(data);
}
