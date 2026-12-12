/**
 * Natija ko'rinishi uchun sof yordamchilar (hisob-kitob emas — ball va foiz serverdan keladi).
 */

/** 0 → "0 soniya"; 65 → "1 daqiqa 5 soniya"; 3720 → "1 soat 2 daqiqa". */
export function formatDuration(totalSeconds: number): string {
  const total = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return m > 0 ? `${h} soat ${m} daqiqa` : `${h} soat`;
  if (m > 0) return s > 0 ? `${m} daqiqa ${s} soniya` : `${m} daqiqa`;
  return `${s} soniya`;
}

/** Ballni ortiqcha nollarsiz ko'rsatish: 6 → "6", 6.5 → "6.5", 6.25 → "6.25". */
export function formatPoints(value: number): string {
  if (!Number.isFinite(value)) return "0";
  return String(Math.round(value * 100) / 100);
}

export type ReviewState = "correct" | "wrong" | "unanswered" | "neutral";

/** Ko'rib chiqishdagi savol holati (tanlov ko'rsatilmasa — neytral). */
export function reviewState(item: {
  selectedOptionId: string | null;
  isCorrect: boolean | null;
}): ReviewState {
  if (item.isCorrect === null) return "neutral";
  if (item.selectedOptionId === null) return "unanswered";
  return item.isCorrect ? "correct" : "wrong";
}
