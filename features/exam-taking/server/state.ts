import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";

import { attemptStateSchema, type AttemptState } from "../schemas";

/**
 * Imtihon oynasi holati — o'quvchining o'z sessiyasi bilan (RLS + SECURITY DEFINER ichida egalik
 * tekshiruvi). Muddat o'tgan bo'lsa server shu chaqiriqda avto-topshiradi. Begona yoki yo'q urinish → null.
 * Natija Zod bilan oq ro'yxatdan o'tkaziladi: bazadan ortiqcha maydon kelsa ham mijozga yetmaydi.
 */
export async function getAttemptState(attemptId: string): Promise<AttemptState | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("get_attempt_state", { p_attempt: attemptId });
  if (error) {
    if (error.hint === "attempt_not_found") return null;
    throw new Error(`get_attempt_state: ${error.code} ${error.message}`);
  }
  return attemptStateSchema.parse(data);
}

/** Imtihon sahifasi uchun: o'quvchining shu imtihondagi urinishlari (yangisi birinchi). */
export async function listMyAttempts(examId: string) {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("exam_attempts")
    .select("id, attempt_no, status, deadline_at, submitted_at")
    .eq("exam_id", examId)
    .order("attempt_no", { ascending: false });
  if (error) throw new Error(`exam_attempts: ${error.code} ${error.message}`);
  return data;
}
