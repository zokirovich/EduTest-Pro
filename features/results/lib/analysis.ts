import type { ItemAnalysisItem } from "../schemas";

/**
 * Item analysis talqini (klassik test nazariyasi). Hisob bazada; bu yerda faqat chegaralar va
 * belgilar — sof funksiyalar, unit testlangan.
 *
 *  - Qiyinlik p (to'g'ri javob ulushi): p > 0.90 — juda oson, p < 0.20 — juda qiyin.
 *  - Diskriminatsiya D = p(yuqori 27%) − p(past 27%), Ebel shkalasi:
 *    D ≥ 0.40 a'lo, ≥ 0.30 yaxshi, ≥ 0.20 o'rtacha, < 0.20 yomon, < 0 — teskari (kalitni tekshiring).
 *  - Distraktor: xato variantni javob berganlarning 5% dan kami tanlasa — "ishlamaydigan";
 *    yuqori guruh past guruhdan ko'proq tanlasa — "teskari" (savol yoki kalit noaniq bo'lishi mumkin).
 */
export const VERY_EASY_P = 0.9;
export const VERY_HARD_P = 0.2;
export const NON_FUNCTIONAL_SHARE = 0.05;
export const LOW_SAMPLE = 20;

export type DiscriminationLevel = "excellent" | "good" | "fair" | "poor" | "negative";

export function discriminationLevel(d: number | null): DiscriminationLevel | null {
  if (d === null || !Number.isFinite(d)) return null;
  if (d < 0) return "negative";
  if (d >= 0.4) return "excellent";
  if (d >= 0.3) return "good";
  if (d >= 0.2) return "fair";
  return "poor";
}

export type ItemFlag =
  | { kind: "very_easy" }
  | { kind: "very_hard" }
  | { kind: "poor_discrimination" }
  | { kind: "negative_discrimination" }
  | { kind: "non_functional"; labels: string[] }
  | { kind: "reversed_distractor"; labels: string[] };

export function itemFlags(item: ItemAnalysisItem): ItemFlag[] {
  const flags: ItemFlag[] = [];
  if (item.responses === 0) return flags;
  if (item.difficulty > VERY_EASY_P) flags.push({ kind: "very_easy" });
  if (item.difficulty < VERY_HARD_P) flags.push({ kind: "very_hard" });
  const level = discriminationLevel(item.discrimination);
  if (level === "negative") flags.push({ kind: "negative_discrimination" });
  else if (level === "poor") flags.push({ kind: "poor_discrimination" });

  const distractors = item.options.filter((o) => o.id !== item.correctOptionId);
  // Juda oson savolda deyarli hamma to'g'ri javob beradi — distraktorlar tabiiy ravishda tanlanmaydi.
  if (item.difficulty <= VERY_EASY_P) {
    const nonFunctional = distractors
      .filter((o) => o.count / item.responses < NON_FUNCTIONAL_SHARE)
      .map((o) => o.label);
    if (nonFunctional.length > 0) flags.push({ kind: "non_functional", labels: nonFunctional });
  }
  const reversed = distractors.filter((o) => o.upper > o.lower).map((o) => o.label);
  if (reversed.length > 0) flags.push({ kind: "reversed_distractor", labels: reversed });
  return flags;
}

/** "Juda oson/qiyin" yoki yomon/teskari diskriminatsiya — o'qituvchi qayta ko'rishi kerak. */
export function needsAttention(flags: readonly ItemFlag[]): boolean {
  return flags.some((f) =>
    ["very_easy", "very_hard", "poor_discrimination", "negative_discrimination"].includes(f.kind),
  );
}

/** 0.6667 → "0.67"; null → "—". */
export function formatIndex(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return value.toFixed(2);
}

/** Ulush foizda: 27 / 30 → 90. */
export function sharePercent(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part / whole) * 1000) / 10;
}
