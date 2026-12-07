import { z } from "zod";

import { FILE_KINDS } from "./import/file-types";
import { TABLE_FIELDS } from "./import/table-parser";
import {
  DIFFICULTIES,
  MAX_OPTION_TEXT,
  MAX_OPTIONS,
  MAX_POINTS,
  MAX_QUESTION_TEXT,
  MIN_OPTIONS,
  QUESTION_TYPES,
} from "./import/types";

const uuid = (message: string) => z.guid({ error: message });
const optionalText = (max: number, label: string) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z
      .string()
      .trim()
      .max(max, { error: `${label} ${max} belgidan oshmasin` })
      .nullable()
      .optional(),
  );

/* ------------------------------------------------------------------ */
/* Banklar                                                             */
/* ------------------------------------------------------------------ */

const bankFields = {
  title: z
    .string({ error: "Bank nomini kiriting" })
    .trim()
    .min(1, { error: "Bank nomini kiriting" })
    .max(200, { error: "Nom 200 belgidan oshmasin" }),
  subject: optionalText(100, "Fan nomi"),
  description: optionalText(2000, "Tavsif"),
};

export const createBankSchema = z.object(bankFields);
export type CreateBankInput = z.input<typeof createBankSchema>;

export const updateBankSchema = z.object({ bankId: uuid("Bank topilmadi"), ...bankFields });
export type UpdateBankInput = z.input<typeof updateBankSchema>;

export const bankIdSchema = z.object({ bankId: uuid("Bank topilmadi") });
export type BankIdInput = z.input<typeof bankIdSchema>;

/* ------------------------------------------------------------------ */
/* Savol                                                               */
/* ------------------------------------------------------------------ */

export const questionPayloadSchema = z
  .object({
    text: z
      .string()
      .trim()
      .min(1, { error: "Savol matnini kiriting" })
      .max(MAX_QUESTION_TEXT, { error: `Savol matni ${MAX_QUESTION_TEXT} belgidan oshmasin` }),
    type: z.enum(QUESTION_TYPES, { error: "Savol turini tanlang" }),
    options: z
      .array(
        z
          .string()
          .trim()
          .min(1, { error: "Variant bo'sh bo'lmasin" })
          .max(MAX_OPTION_TEXT, { error: `Variant ${MAX_OPTION_TEXT} belgidan oshmasin` }),
      )
      .min(MIN_OPTIONS, { error: `Kamida ${MIN_OPTIONS} ta variant kerak` })
      .max(MAX_OPTIONS, { error: `Ko'pi bilan ${MAX_OPTIONS} ta variant` }),
    correct: z
      .number({ error: "To'g'ri javobni belgilang" })
      .int()
      .min(0, { error: "To'g'ri javobni belgilang" }),
    subject: optionalText(200, "Fan"),
    topic: optionalText(200, "Mavzu"),
    difficulty: z.enum(DIFFICULTIES, { error: "Qiyinlikni tanlang" }),
    points: z.coerce
      .number({ error: "Ballni kiriting" })
      .gt(0, { error: "Ball 0 dan katta bo'lsin" })
      .max(MAX_POINTS, { error: `Ball ${MAX_POINTS} dan oshmasin` })
      .multipleOf(0.01, { error: "Ball ko'pi bilan 2 xona kasr" }),
  })
  .superRefine((q, ctx) => {
    if (q.correct >= q.options.length) {
      ctx.addIssue({ code: "custom", path: ["correct"], message: "To'g'ri javobni belgilang" });
    }
    if (q.type === "true_false" && q.options.length !== 2) {
      ctx.addIssue({
        code: "custom",
        path: ["options"],
        message: "To'g'ri/Noto'g'ri savolda 2 ta variant bo'ladi",
      });
    }
    const seen = new Set<string>();
    q.options.forEach((o, i) => {
      const k = o.toLowerCase();
      if (seen.has(k))
        ctx.addIssue({
          code: "custom",
          path: ["options", i],
          message: "Variantlar takrorlanmasin",
        });
      seen.add(k);
    });
  });
export type QuestionPayloadInput = z.input<typeof questionPayloadSchema>;

export const saveQuestionSchema = z.object({
  bankId: uuid("Bank topilmadi"),
  questionId: uuid("Savol topilmadi").nullable().optional(),
  question: questionPayloadSchema,
});
export type SaveQuestionInput = z.input<typeof saveQuestionSchema>;

export const BULK_ACTIONS = ["delete", "difficulty", "points", "topic"] as const;
export const bulkQuestionsSchema = z
  .object({
    bankId: uuid("Bank topilmadi"),
    ids: z.array(z.guid()).min(1, { error: "Savollarni tanlang" }).max(500),
    action: z.enum(BULK_ACTIONS),
    value: z.string().trim().max(200).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.action === "difficulty" && !(DIFFICULTIES as readonly string[]).includes(v.value ?? "")) {
      ctx.addIssue({ code: "custom", path: ["value"], message: "Qiyinlikni tanlang" });
    }
    if (v.action === "points" && !/^\d{1,3}(\.\d{1,2})?$/.test(v.value ?? "")) {
      ctx.addIssue({ code: "custom", path: ["value"], message: "Ball: masalan 1 yoki 2.5" });
    }
  });
export type BulkQuestionsInput = z.input<typeof bulkQuestionsSchema>;

export const questionListParamsSchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  type: z.enum(QUESTION_TYPES).optional().catch(undefined),
  difficulty: z.enum(DIFFICULTIES).optional().catch(undefined),
  topic: z.string().trim().max(200).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).optional().catch(undefined),
});

export const bankListParamsSchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).optional().catch(undefined),
});

/* ------------------------------------------------------------------ */
/* Import                                                              */
/* ------------------------------------------------------------------ */

export const importDefaultsSchema = z.object({
  subject: optionalText(200, "Fan"),
  topic: optionalText(200, "Mavzu"),
  difficulty: z.enum(DIFFICULTIES).default("medium"),
  points: z.coerce.number().gt(0).max(MAX_POINTS).multipleOf(0.01).default(1),
});

export const createImportSchema = z.object({
  bankId: uuid("Bank topilmadi"),
  fileName: z.string().trim().min(1).max(255),
  size: z.number().int().min(1),
  mime: z.string().max(200),
  defaults: importDefaultsSchema,
});
export type CreateImportInput = z.input<typeof createImportSchema>;

export const jobIdSchema = z.object({ jobId: uuid("Import topilmadi") });
export type JobIdInput = z.input<typeof jobIdSchema>;

export const remapSchema = z.object({
  jobId: uuid("Import topilmadi"),
  mapping: z.partialRecord(z.enum(TABLE_FIELDS), z.number().int().min(0).max(200).nullable()),
});
export type RemapInput = z.input<typeof remapSchema>;

export const updateItemSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("edit"),
    jobId: uuid("Import topilmadi"),
    itemId: uuid("Qator topilmadi"),
    question: questionPayloadSchema,
  }),
  z.object({
    action: z.literal("exclude"),
    jobId: uuid("Import topilmadi"),
    itemId: uuid("Qator topilmadi"),
  }),
  z.object({
    action: z.literal("include"),
    jobId: uuid("Import topilmadi"),
    itemId: uuid("Qator topilmadi"),
  }),
]);
export type UpdateItemInput = z.input<typeof updateItemSchema>;

export const fileKindSchema = z.enum(FILE_KINDS);
