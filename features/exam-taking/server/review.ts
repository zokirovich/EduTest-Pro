import "server-only";

import { z } from "zod";

import { createSupabaseServerClient } from "@/lib/supabase/server";

/*
 * Topshirilgan urinishni ko'rib chiqish. Bu sxema ATAYLAB alohida, faqat serverda ishlatiladigan
 * faylda: to'g'ri javob maydonlari mijoz bundle'iga hech qachon tushmaydi. Nima ko'rinishini
 * baza (get_attempt_review) imtihon sozlamalariga qarab hal qiladi; bu yerda faqat oq ro'yxat.
 */
const num = z.coerce.number();

const reviewItemSchema = z.object({
  position: num,
  text: z.string(),
  points: num,
  options: z.array(z.object({ id: z.string(), label: z.string(), text: z.string() })),
  selectedOptionId: z.string().nullable(),
  isCorrect: z.boolean().nullable(),
  awardedPoints: num.nullable(),
  correctOptionId: z.string().nullable(),
  explanation: z.string().nullable(),
});
export type ReviewItem = z.infer<typeof reviewItemSchema>;

export const attemptReviewSchema = z.object({
  available: z.boolean(),
  reason: z.enum(["not_finished", "hidden", "after_end"]).nullable(),
  showAnswers: z.boolean(),
  showSelection: z.boolean().optional().default(false),
  items: z.array(reviewItemSchema),
});
export type AttemptReview = z.infer<typeof attemptReviewSchema>;

/** O'quvchining o'z sessiyasi bilan; begona urinish → null. */
export async function getAttemptReview(attemptId: string): Promise<AttemptReview | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("get_attempt_review", { p_attempt: attemptId });
  if (error) {
    if (error.hint === "attempt_not_found") return null;
    throw new Error(`get_attempt_review: ${error.code} ${error.message}`);
  }
  return attemptReviewSchema.parse(data);
}
