/** Navigatsiya katakchasi holati: hozirgi (ko'k) > belgilangan (sariq) > javob berilgan (yashil) > berilmagan (kulrang). */
export type NavState = "current" | "flagged" | "answered" | "unanswered";

export function navState(opts: {
  current: boolean;
  flagged: boolean;
  answered: boolean;
}): NavState {
  if (opts.current) return "current";
  if (opts.flagged) return "flagged";
  return opts.answered ? "answered" : "unanswered";
}

export function countUnanswered(
  questionIds: readonly string[],
  answered: ReadonlySet<string>,
): number {
  return questionIds.filter((id) => !answered.has(id)).length;
}

/** Oldingi/keyingi indeks (chegaradan chiqmaydi). */
export function stepIndex(current: number, delta: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(total - 1, Math.max(0, current + delta));
}
