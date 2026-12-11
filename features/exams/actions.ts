"use server";

import type { PostgrestError } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";

import { ActionError, defineAction, type ActionResult } from "@/lib/actions/define-action";
import { STAFF_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";
import type { Json } from "@/lib/supabase/database.types";
import { createSupabaseServerClient } from "@/lib/supabase/server";

import {
  examFormSchema,
  examIdSchema,
  examStatusSchema,
  type ExamFormInput,
  type ExamIdInput,
  type ExamStatusInput,
} from "./schemas";

const em = messages.exams;

/** Bazadagi biznes qoidasi (hint) → foydalanuvchiga tushunarli xato. Xabarlar SQL'da o'zbekcha. */
function examError(error: PostgrestError, where: string): ActionError | Error {
  switch (error.hint) {
    case "not_enough_questions":
      return new ActionError("VALIDATION", error.message, { questionCount: [error.message] });
    case "window_required":
    case "window_past":
      return new ActionError("VALIDATION", error.message, { endAt: [error.message] });
    case "bank_forbidden":
      return new ActionError("VALIDATION", error.message, { bankId: [error.message] });
    case "invalid_exam":
    case "class_forbidden":
    case "student_forbidden":
      return new ActionError("VALIDATION", error.message);
    case "exam_locked":
    case "invalid_transition":
    case "no_assignees":
    case "exam_not_draft":
      return new ActionError("BUSINESS_RULE", error.message);
    case "exam_not_found":
      return new ActionError("NOT_FOUND", em.notFound);
  }
  if (error.code === "42501") return new ActionError("NOT_FOUND", em.notFound);
  return new Error(`${where}: ${error.code || error.message}`);
}

function revalidateExam(id?: string) {
  revalidatePath("/teacher/exams");
  if (id) revalidatePath(`/teacher/exams/${id}`);
}

const saveExam = defineAction({
  name: "exam.save",
  roles: STAFF_ROLES,
  input: examFormSchema,
  rateLimit: { limit: 120, windowMs: 10 * 60_000 },
  handler: async ({ input }) => {
    const db = await createSupabaseServerClient();
    const { data, error } = await db.rpc("save_exam", {
      p_exam: input.examId ?? undefined,
      p_payload: {
        title: input.title,
        description: input.description,
        subjectId: input.subjectId,
        bankId: input.bankId,
        questionCount: input.questionCount,
        questionPoints: input.questionPoints,
        durationMinutes: input.durationMinutes,
        startAt: input.startAt,
        endAt: input.endAt,
        maxAttempts: input.maxAttempts,
        passPercent: input.passPercent,
        shuffleQuestions: input.shuffleQuestions,
        shuffleOptions: input.shuffleOptions,
        antiCheat: input.antiCheat,
        resultVisibility: input.resultVisibility,
        answersVisibility: input.answersVisibility,
        classIds: input.classIds,
        studentIds: input.studentIds,
      } as unknown as Json,
    });
    if (error) throw examError(error, "save_exam");
    revalidateExam(data);
    return { id: data, created: !input.examId };
  },
  audit: {
    entityType: "exam",
    entityId: (_i, out) => out.id,
    metadata: (input, out) => ({
      created: out.created,
      bankId: input.bankId,
      questionCount: input.questionCount,
      questionPoints: input.questionPoints,
      classes: input.classIds.length,
      students: input.studentIds.length,
    }),
  },
});

export async function saveExamAction(
  input: ExamFormInput,
): Promise<ActionResult<{ id: string; created: boolean }>> {
  return saveExam(input);
}

const setExamStatus = defineAction({
  name: "exam.status",
  roles: STAFF_ROLES,
  input: examStatusSchema,
  rateLimit: { limit: 60, windowMs: 10 * 60_000 },
  handler: async ({ input }) => {
    const db = await createSupabaseServerClient();
    const { data, error } = await db.rpc("set_exam_status", {
      p_exam: input.examId,
      p_action: input.action,
    });
    if (error) throw examError(error, "set_exam_status");
    revalidateExam(input.examId);
    return { id: input.examId, status: data };
  },
  audit: {
    entityType: "exam",
    entityId: (input) => input.examId,
    metadata: (input, out) => ({ action: input.action, status: out.status }),
  },
});

export async function examStatusAction(
  input: ExamStatusInput,
): Promise<ActionResult<{ id: string; status: string }>> {
  return setExamStatus(input);
}

const copyExam = defineAction({
  name: "exam.copy",
  roles: STAFF_ROLES,
  input: examIdSchema,
  rateLimit: { limit: 30, windowMs: 10 * 60_000 },
  handler: async ({ input }) => {
    const db = await createSupabaseServerClient();
    const { data, error } = await db.rpc("copy_exam", { p_exam: input.examId });
    if (error) throw examError(error, "copy_exam");
    revalidateExam();
    return { id: data, sourceId: input.examId };
  },
  audit: {
    entityType: "exam",
    entityId: (_i, out) => out.id,
    metadata: (_i, out) => ({ copiedFrom: out.sourceId }),
  },
});

export async function copyExamAction(
  input: ExamIdInput,
): Promise<ActionResult<{ id: string; sourceId: string }>> {
  return copyExam(input);
}

const deleteExam = defineAction({
  name: "exam.delete",
  roles: STAFF_ROLES,
  input: examIdSchema,
  rateLimit: { limit: 30, windowMs: 10 * 60_000 },
  handler: async ({ input }) => {
    const db = await createSupabaseServerClient();
    const { data, error } = await db.rpc("soft_delete_exam", { p_exam: input.examId });
    if (error) throw examError(error, "soft_delete_exam");
    revalidateExam();
    return { id: input.examId, deleted: data };
  },
  audit: {
    entityType: "exam",
    entityId: (input) => input.examId,
    metadata: (_i, out) => ({ deleted: out.deleted }),
  },
});

export async function deleteExamAction(
  input: ExamIdInput,
): Promise<ActionResult<{ id: string; deleted: boolean }>> {
  return deleteExam(input);
}
