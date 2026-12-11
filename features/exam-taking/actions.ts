"use server";

import type { ActionResult } from "@/lib/actions/errors";

import { startExam } from "./server/operations";

/**
 * "Imtihonni boshlash / Davom ettirish": ochiq urinish bo'lsa o'sha variant qaytadi (qayta
 * generatsiya qilinmaydi), aks holda server yangi variant yaratadi. Mijoz /exam/<id> ga o'tadi.
 */
export async function startExamAction(
  examId: string,
): Promise<ActionResult<{ attemptId: string }>> {
  const res = await startExam({ examId });
  return res.ok ? { ok: true, data: { attemptId: res.data.attemptId } } : res;
}
