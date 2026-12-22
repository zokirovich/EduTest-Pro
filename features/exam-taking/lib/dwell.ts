/**
 * Savolga sarflangan vaqtni (dwell) hisoblash — sof, vaqt manbai tashqaridan beriladi (testlanadi).
 *
 * Faqat analitika uchun: server bu qiymatni MAX bilan saqlaydi va urinishda haqiqatan o'tgan vaqtdan
 * oshirmaydi; ballga hech qanday ta'siri yo'q. Oyna yashirin bo'lsa (boshqa tab) vaqt hisoblanmaydi.
 */
export type DwellTracker = {
  /** Hozir ko'rinayotgan savol (null — hech qaysi). */
  setActive: (attemptQuestionId: string | null) => void;
  /** Oyna yashirin/ko'rinadigan. */
  setPaused: (paused: boolean) => void;
  /** Jami millisekundlar (saqlash uchun). */
  rawMs: () => Record<string, number>;
  /** Serverga: jami butun soniyalar (0 dan kattalari). */
  seconds: () => Record<string, number>;
};

export function createDwellTracker(
  initialMs: Record<string, number>,
  now: () => number = () => Date.now(),
): DwellTracker {
  const totals: Record<string, number> = {};
  for (const [k, v] of Object.entries(initialMs)) {
    if (Number.isFinite(v) && v > 0) totals[k] = v;
  }
  let active: string | null = null;
  let paused = false;
  let since = now();

  const commit = () => {
    const t = now();
    if (active && !paused) totals[active] = (totals[active] ?? 0) + Math.max(0, t - since);
    since = t;
  };

  return {
    setActive(id) {
      commit();
      active = id;
    },
    setPaused(p) {
      commit();
      paused = p;
    },
    rawMs() {
      commit();
      return { ...totals };
    },
    seconds() {
      commit();
      const out: Record<string, number> = {};
      for (const [k, ms] of Object.entries(totals)) {
        const s = Math.floor(ms / 1000);
        if (s > 0) out[k] = s;
      }
      return out;
    },
  };
}

/** localStorage'dan o'qilgan qiymatni tekshirish (buzilgan bo'lsa — bo'sh). */
export function parseStoredDwell(raw: string | null): Record<string, number> {
  if (!raw) return {};
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (typeof v === "number" && Number.isFinite(v) && v >= 0) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}
