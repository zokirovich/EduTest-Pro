import { z } from "zod";

import { messages } from "@/lib/i18n";
import { tashkentInputToIso } from "@/lib/time";

const em = messages.exams;

export const EXAM_STATUSES = ["draft", "scheduled", "active", "completed", "archived"] as const;
export type ExamStatusValue = (typeof EXAM_STATUSES)[number];
export const RESULT_VISIBILITY = ["none", "percent", "full"] as const;
export type ResultVisibility = (typeof RESULT_VISIBILITY)[number];
export const ANSWERS_VISIBILITY = ["never", "after_submit", "after_end"] as const;
export type AnswersVisibility = (typeof ANSWERS_VISIBILITY)[number];
export const EXAM_STATUS_ACTIONS = ["publish", "unpublish", "archive"] as const;

/** `<input type="datetime-local">` (Toshkent vaqti) → ISO yoki null (bo'sh). */
const localDateTime = z
  .string()
  .trim()
  .max(25)
  .optional()
  .transform((v, ctx) => {
    if (!v) return null;
    const iso = tashkentInputToIso(v);
    if (!iso) {
      ctx.addIssue({ code: "custom", message: em.invalidDate });
      return z.NEVER;
    }
    return iso;
  });

const uuidList = (max: number) => z.array(z.guid()).max(max).default([]);

export const examFormSchema = z
  .object({
    examId: z.guid().nullish(),
    title: z
      .string({ error: em.titleRequired })
      .trim()
      .min(1, { error: em.titleRequired })
      .max(200),
    description: z
      .string()
      .trim()
      .max(2000)
      .nullish()
      .transform((v) => v || null),
    subjectId: z
      .union([z.guid(), z.literal("")])
      .nullish()
      .transform((v) => v || null),
    bankId: z.guid({ error: em.bankRequired }),
    questionCount: z.coerce.number().int().min(1).max(500),
    questionPoints: z.coerce.number().positive().max(100).multipleOf(0.01),
    durationMinutes: z.coerce.number().int().min(1).max(600),
    startAt: localDateTime,
    endAt: localDateTime,
    maxAttempts: z.coerce.number().int().min(1).max(10),
    passPercent: z.coerce.number().min(0).max(100).default(0),
    shuffleQuestions: z.boolean().default(true),
    shuffleOptions: z.boolean().default(true),
    antiCheat: z.boolean().default(false),
    resultVisibility: z.enum(RESULT_VISIBILITY).default("full"),
    answersVisibility: z.enum(ANSWERS_VISIBILITY).default("never"),
    classIds: uuidList(100),
    studentIds: uuidList(2000),
  })
  .superRefine((v, ctx) => {
    if ((v.startAt === null) !== (v.endAt === null)) {
      ctx.addIssue({
        code: "custom",
        path: [v.startAt ? "endAt" : "startAt"],
        message: em.bothOrNone,
      });
    } else if (v.startAt && v.endAt && v.endAt <= v.startAt) {
      ctx.addIssue({ code: "custom", path: ["endAt"], message: em.endBeforeStart });
    }
  });
export type ExamFormInput = z.input<typeof examFormSchema>;
export type ExamFormValues = z.output<typeof examFormSchema>;

export const examIdSchema = z.object({ examId: z.guid() });
export type ExamIdInput = z.input<typeof examIdSchema>;

export const examStatusSchema = z.object({ examId: z.guid(), action: z.enum(EXAM_STATUS_ACTIONS) });
export type ExamStatusInput = z.input<typeof examStatusSchema>;

export const examListParamsSchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  status: z.enum(EXAM_STATUSES).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).optional().catch(undefined),
});
