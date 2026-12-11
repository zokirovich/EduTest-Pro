/**
 * Offline navbat mantig'i (saqlash qatlamidan mustaqil — unit test qilinadi).
 *
 *  - Javob: kalit `attemptId:aq:<savol>` — bir savol uchun faqat ENG SO'NGGI tanlov kutadi
 *    (eskisini yuborishning ma'nosi yo'q: server baribir eskirgan client_seq'ni e'tiborsiz qoldiradi).
 *  - Hodisa (anti-cheat): har biri alohida kalit bilan.
 *  - Yuborish tartibi: client_seq bo'yicha (tanlangan tartibda).
 */
export type AnswerItem = {
  key: string;
  kind: "answer";
  attemptId: string;
  attemptQuestionId: string;
  optionId: string | null;
  clientSeq: number;
  idempotencyKey: string;
};
export type EventItem = {
  key: string;
  kind: "event";
  attemptId: string;
  clientSeq: number;
  idempotencyKey: string;
  clientAt: string;
};
export type QueueItem = AnswerItem | EventItem;

export const answerKey = (attemptId: string, attemptQuestionId: string) =>
  `${attemptId}:aq:${attemptQuestionId}`;
export const eventKey = (attemptId: string, idempotencyKey: string) =>
  `${attemptId}:ev:${idempotencyKey}`;

export function orderForSync(items: readonly QueueItem[], attemptId: string): QueueItem[] {
  return items.filter((i) => i.attemptId === attemptId).sort((a, b) => a.clientSeq - b.clientSeq);
}

/**
 * Har tanlovda o'sib boradigan tartib raqami. Sahifa yangilansa ham kamaymaydi (vaqtga bog'langan),
 * bir millisekundda bir necha bosish bo'lsa ham takrorlanmaydi.
 */
export function createSeqGenerator(now: () => number = Date.now) {
  let last = 0;
  return () => {
    const candidate = now() * 1000;
    last = candidate > last ? candidate : last + 1;
    return last;
  };
}

export type SaveStatus = "saved" | "duplicate" | "stale" | "time_up" | "closed";

/** Server javobiga ko'ra navbat elementi bilan nima qilinadi. */
export type Outcome =
  | { action: "done"; serverOptionId?: string | null; serverSeq?: number }
  | { action: "retry" } // tarmoq/server vaqtincha — keyinroq
  | { action: "closed"; reason: "time_up" | "closed" } // urinish yopildi — sinxron to'xtaydi
  | { action: "drop" }; // noto'g'ri so'rov — qayta yuborishning foydasi yo'q

export function classifyResponse(httpStatus: number | null, body: unknown): Outcome {
  if (httpStatus === null) return { action: "retry" }; // javob kelmadi (offline)
  if (httpStatus >= 500 || httpStatus === 429 || httpStatus === 408) return { action: "retry" };
  if (httpStatus === 401) return { action: "retry" }; // sessiya yangilanguncha
  const data = (
    body as {
      ok?: boolean;
      data?: { status?: string; optionId?: string | null; clientSeq?: number };
    }
  )?.data;
  if (httpStatus === 200 && data) {
    if (data.status === "time_up" || data.status === "closed")
      return { action: "closed", reason: data.status };
    if (data.status === "stale")
      return { action: "done", serverOptionId: data.optionId ?? null, serverSeq: data.clientSeq };
    return { action: "done" };
  }
  if (httpStatus === 200) return { action: "done" };
  return { action: "drop" };
}

/** Qayta urinish kutishi: 1 s → 2 s → 4 s → … ko'pi bilan 15 s. */
export function backoffMs(failures: number): number {
  return Math.min(15_000, 1000 * 2 ** Math.max(0, failures - 1));
}
