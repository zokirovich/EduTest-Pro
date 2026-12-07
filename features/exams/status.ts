import type { ExamStatusValue } from "./schemas";

/**
 * Vaqt bo'yicha haqiqiy holat (bazadagi private.exam_effective_status bilan bir xil qoida):
 * scheduled → active (boshlanish vaqti kelganda) → completed (tugash vaqti o'tganda).
 */
export function effectiveExamStatus(
  status: ExamStatusValue,
  startAt: string | null,
  endAt: string | null,
  now: Date = new Date(),
): ExamStatusValue {
  const t = now.getTime();
  if ((status === "scheduled" || status === "active") && endAt && t >= new Date(endAt).getTime())
    return "completed";
  if (status === "scheduled" && startAt && t >= new Date(startAt).getTime()) return "active";
  return status;
}
