"use server";

import { revalidatePath } from "next/cache";

import { ActionError, defineAction, type ActionResult } from "@/lib/actions/define-action";
import { STAFF_ROLES } from "@/lib/auth/types";
import { messages, t } from "@/lib/i18n";
import type { Json } from "@/lib/supabase/database.types";
import { createSupabaseServerClient } from "@/lib/supabase/server";

import {
  bankIdSchema,
  bulkQuestionsSchema,
  createBankSchema,
  saveQuestionSchema,
  updateBankSchema,
  type BankIdInput,
  type BulkQuestionsInput,
  type SaveQuestionInput,
} from "./schemas";

const bm = messages.banks;
const qm = messages.questions;

type Db = Awaited<ReturnType<typeof createSupabaseServerClient>>;

async function subjectId(
  db: Db,
  organizationId: string,
  name: string | null | undefined,
): Promise<string | null> {
  if (!name) return null;
  const { data, error } = await db.rpc("ensure_subject", { p_org: organizationId, p_name: name });
  if (error) throw new Error(`ensure_subject: ${error.code || error.message}`);
  return data;
}

/* ------------------------------------------------------------------ */
/* Banklar                                                             */
/* ------------------------------------------------------------------ */

const createBank = defineAction({
  name: "bank.create",
  roles: STAFF_ROLES,
  input: createBankSchema,
  rateLimit: { limit: 60, windowMs: 10 * 60_000 },
  handler: async ({ input, user }) => {
    const db = await createSupabaseServerClient();
    const subject = await subjectId(db, user.organizationId, input.subject);
    // id serverda yaratiladi va `.select()` (RETURNING) ishlatilmaydi:
    // SELECT siyosati `can_manage_bank(id)` shu so'rov ichida qo'shilgan
    // qatorni ko'rmaydi, shuning uchun PostgREST RETURNING 42501 qaytaradi.
    const id = crypto.randomUUID();
    const { error } = await db.from("question_banks").insert({
      id,
      organization_id: user.organizationId,
      owner_id: user.id,
      title: input.title,
      description: input.description ?? null,
      subject_id: subject,
    });
    if (error) throw new Error(`question_banks: ${error.code || error.message}`);
    revalidatePath("/teacher/banks");
    return { id };
  },
  audit: {
    entityType: "question_bank",
    entityId: (_i, out) => out.id,
    metadata: (input) => ({ title: input.title, subject: input.subject ?? null }),
  },
});

const updateBank = defineAction({
  name: "bank.update",
  roles: STAFF_ROLES,
  input: updateBankSchema,
  rateLimit: { limit: 120, windowMs: 10 * 60_000 },
  handler: async ({ input, user }) => {
    const db = await createSupabaseServerClient();
    const subject = await subjectId(db, user.organizationId, input.subject);
    // RLS: faqat bank egasi yoki admin; boshqa bank — 0 qator → NOT_FOUND
    const { data, error } = await db
      .from("question_banks")
      .update({ title: input.title, description: input.description ?? null, subject_id: subject })
      .eq("id", input.bankId)
      .is("deleted_at", null)
      .select("id")
      .maybeSingle();
    if (error) throw new Error(`question_banks: ${error.code || error.message}`);
    if (!data) throw new ActionError("NOT_FOUND", bm.notFound);
    revalidatePath(`/teacher/banks/${input.bankId}`);
    return { id: data.id };
  },
  audit: {
    entityType: "question_bank",
    entityId: (_i, out) => out.id,
    metadata: (input) => ({ title: input.title, subject: input.subject ?? null }),
  },
});

const deleteBank = defineAction({
  name: "bank.delete",
  roles: STAFF_ROLES,
  input: bankIdSchema,
  rateLimit: { limit: 60, windowMs: 10 * 60_000 },
  handler: async ({ input }) => {
    const db = await createSupabaseServerClient();
    const { data, error } = await db.rpc("soft_delete_bank", { p_bank: input.bankId });
    if (error) {
      if (error.hint === "bank_in_use") throw new ActionError("BUSINESS_RULE", bm.inUse);
      if (error.code === "42501") throw new ActionError("NOT_FOUND", bm.notFound);
      throw new Error(`soft_delete_bank: ${error.code || error.message}`);
    }
    revalidatePath("/teacher/banks");
    return { id: input.bankId, changed: Boolean(data) };
  },
  audit: {
    entityType: "question_bank",
    entityId: (_i, out) => out.id,
    metadata: (_i, out) => ({ changed: out.changed }),
  },
});

export type BankFormState = ActionResult<{ id: string }> | null;

function bankForm(formData: FormData) {
  const get = (k: string) => {
    const v = formData.get(k);
    return typeof v === "string" ? v : "";
  };
  return {
    title: get("title"),
    subject: get("subject"),
    description: get("description"),
    bankId: get("bankId"),
  };
}

export async function createBankFormAction(
  _prev: BankFormState,
  formData: FormData,
): Promise<BankFormState> {
  const { title, subject, description } = bankForm(formData);
  return createBank({ title, subject, description });
}

export async function updateBankFormAction(
  _prev: BankFormState,
  formData: FormData,
): Promise<BankFormState> {
  return updateBank(bankForm(formData));
}

export async function deleteBankAction(input: BankIdInput): Promise<ActionResult<{ id: string }>> {
  const res = await deleteBank(input);
  return res.ok ? { ok: true, data: { id: res.data.id } } : res;
}

/* ------------------------------------------------------------------ */
/* Savollar                                                            */
/* ------------------------------------------------------------------ */

/**
 * Savolni yaratish/tahrirlash. Savol + variantlar + to'g'ri javob kaliti — BITTA tranzaksiyada
 * (save_question RPC, RLS ostida). Tuzilma bazada qayta tekshiriladi; imtihonda ishlatilgan
 * savolning variantlari/kaliti o'zgarmaydi.
 */
const saveQuestion = defineAction({
  name: "question.save",
  roles: STAFF_ROLES,
  input: saveQuestionSchema,
  rateLimit: { limit: 300, windowMs: 10 * 60_000 },
  handler: async ({ input }) => {
    const db = await createSupabaseServerClient();
    const q = input.question;
    const { data, error } = await db.rpc("save_question", {
      p_bank: input.bankId,
      p_question: input.questionId ?? undefined,
      p_payload: {
        text: q.text,
        type: q.type,
        options: q.options,
        correct: q.correct,
        subject: q.subject ?? null,
        topic: q.topic ?? null,
        difficulty: q.difficulty,
        points: q.points,
      } as unknown as Json,
    });
    if (error) {
      if (error.code === "23505")
        throw new ActionError("VALIDATION", qm.duplicate, { text: [qm.duplicate] });
      if (error.hint === "question_in_use") throw new ActionError("BUSINESS_RULE", qm.inUse);
      if (error.hint === "invalid_question") throw new ActionError("VALIDATION", error.message);
      if (error.code === "42501") throw new ActionError("NOT_FOUND", qm.notFound);
      throw new Error(`save_question: ${error.code || error.message}`);
    }
    revalidatePath(`/teacher/banks/${input.bankId}`);
    return { id: data, created: !input.questionId, bankId: input.bankId };
  },
  audit: {
    entityType: "question",
    entityId: (_i, out) => out.id,
    // To'g'ri javob audit logga yozilmaydi (faqat tuzilma)
    metadata: (input, out) => ({
      bankId: input.bankId,
      created: out.created,
      type: input.question.type,
      options: input.question.options.length,
    }),
  },
});

export async function saveQuestionAction(
  input: SaveQuestionInput,
): Promise<ActionResult<{ id: string; created: boolean }>> {
  const res = await saveQuestion(input);
  return res.ok ? { ok: true, data: { id: res.data.id, created: res.data.created } } : res;
}

const bulkQuestions = defineAction({
  name: "questions.bulk",
  roles: STAFF_ROLES,
  input: bulkQuestionsSchema,
  rateLimit: { limit: 120, windowMs: 10 * 60_000 },
  handler: async ({ input }) => {
    const db = await createSupabaseServerClient();
    const { data, error } = await db.rpc("bulk_update_questions", {
      p_bank: input.bankId,
      p_ids: input.ids,
      p_action: input.action,
      p_value: input.value ?? undefined,
    });
    if (error) {
      if (error.code === "42501") throw new ActionError("NOT_FOUND", messages.banks.notFound);
      if (error.code === "22023") throw new ActionError("VALIDATION", error.message);
      throw new Error(`bulk_update_questions: ${error.code || error.message}`);
    }
    revalidatePath(`/teacher/banks/${input.bankId}`);
    return { count: data ?? 0, bankId: input.bankId };
  },
  audit: {
    entityType: "question_bank",
    entityId: (input) => input.bankId,
    metadata: (input, out) => ({
      action: input.action,
      value: input.value ?? null,
      requested: input.ids.length,
      changed: out.count,
    }),
  },
});

export async function bulkQuestionsAction(
  input: BulkQuestionsInput,
): Promise<ActionResult<{ message: string }>> {
  const res = await bulkQuestions(input);
  if (!res.ok) return res;
  const key = input.action === "delete" ? "questions.bulkDeleted" : "questions.bulkDone";
  return { ok: true, data: { message: t(key, { count: res.data.count }) } };
}
