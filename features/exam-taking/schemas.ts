import { z } from "zod";

/* ------------------------------------------------------------------ */
/* Kirish ma'lumotlari (API so'rovlari)                                 */
/* ------------------------------------------------------------------ */

const id = (error: string) => z.guid({ error });

/*
 * Barcha so'rov sxemalari QAT'IY (strictObject): mijoz qo'shimcha maydon yuborsa (masalan, soxta
 * "score", "isCorrect", "percent") so'rov butunlay rad etiladi — ball faqat serverda hisoblanadi.
 */
export const startExamSchema = z.strictObject({ examId: id("Imtihon topilmadi") });

export const attemptIdSchema = z.strictObject({ attemptId: id("Urinish topilmadi") });

export const saveAnswerSchema = z.strictObject({
  attemptId: id("Urinish topilmadi"),
  attemptQuestionId: id("Savol topilmadi"),
  optionId: id("Variant noto'g'ri").nullable(),
  clientSeq: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  idempotencyKey: id("Kalit noto'g'ri"),
});
export type SaveAnswerInput = z.input<typeof saveAnswerSchema>;

export const heartbeatSchema = z.strictObject({
  attemptId: id("Urinish topilmadi"),
  sessionId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, { error: "Sessiya noto'g'ri" }),
  /** Savolga sarflangan JAMI soniyalar (faqat analitika; server MAX bilan, o'tgan vaqtgacha cheklaydi). */
  dwell: z
    .record(z.guid(), z.number().int().min(0).max(86_400))
    .refine((v) => Object.keys(v).length <= 500, { error: "Juda ko'p savol" })
    .optional(),
});

export const focusEventSchema = z.strictObject({
  attemptId: id("Urinish topilmadi"),
  idempotencyKey: id("Kalit noto'g'ri"),
  clientAt: z.iso.datetime({ offset: true }).optional(),
});

/* ------------------------------------------------------------------ */
/* Server javoblari (RPC → oq ro'yxat; ortiqcha maydon tashlanadi)       */
/* ------------------------------------------------------------------ */

const num = z.coerce.number();

export const optionSchema = z.object({ id: z.string(), label: z.string(), text: z.string() });
export const questionSchema = z.object({
  id: z.string(),
  position: num,
  type: z.string(),
  text: z.string(),
  points: num,
  options: z.array(optionSchema),
});
export type ExamQuestion = z.infer<typeof questionSchema>;

export const attemptStateSchema = z.object({
  attemptId: z.string(),
  examId: z.string(),
  examTitle: z.string(),
  studentName: z.string(),
  attemptNo: num,
  status: z.enum(["in_progress", "submitted"]),
  autoSubmitted: z.boolean(),
  startedAt: z.string(),
  deadlineAt: z.string(),
  submittedAt: z.string().nullable(),
  serverNow: z.string(),
  antiCheat: z.boolean(),
  questionCount: num,
  result: z
    .object({
      score: num,
      maxScore: num,
      percent: num,
      passed: z.boolean(),
      correct: num.nullable(),
      wrong: num.nullable(),
      unanswered: num.nullable(),
      totalCount: num,
      timeSpentSeconds: num,
    })
    .nullable(),
  questions: z.array(questionSchema),
  answers: z.array(
    z.object({ attemptQuestionId: z.string(), optionId: z.string().nullable(), clientSeq: num }),
  ),
});
export type AttemptState = z.infer<typeof attemptStateSchema>;

export const saveAnswerResultSchema = z.object({
  status: z.enum(["saved", "duplicate", "stale", "time_up", "closed"]),
  optionId: z.string().nullable().optional(),
  clientSeq: num.optional(),
  serverNow: z.string(),
});
export type SaveAnswerResult = z.infer<typeof saveAnswerResultSchema>;

export const heartbeatResultSchema = z.object({
  status: z.enum(["in_progress", "submitted"]),
  deadlineAt: z.string(),
  serverNow: z.string(),
  conflict: z.boolean(),
});
export type HeartbeatResult = z.infer<typeof heartbeatResultSchema>;

export const submitResultSchema = z.object({
  status: z.literal("submitted"),
  alreadySubmitted: z.boolean(),
  autoSubmitted: z.boolean(),
  submittedAt: z.string().nullable(),
});
export type SubmitResult = z.infer<typeof submitResultSchema>;

export const startResultSchema = z.object({
  attemptId: z.string(),
  attemptNo: num,
  created: z.boolean(),
  deadlineAt: z.string(),
});
