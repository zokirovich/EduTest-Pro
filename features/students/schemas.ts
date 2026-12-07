import { z } from "zod";

import { LOGIN_RE } from "@/lib/auth/identifier";

import { IMPORT_MAX_ROWS } from "./import-rules";
import { NAME_RE, normalizeName } from "./name";

const nameField = (label: string) =>
  z
    .string({ error: `${label}ni kiriting` })
    .transform(normalizeName)
    .pipe(
      z
        .string()
        .min(1, { error: `${label}ni kiriting` })
        .max(100, { error: `${label} 100 belgidan oshmasin` })
        .regex(NAME_RE, {
          error: `${label}da faqat harf, bo'sh joy, apostrof va chiziqcha bo'lsin`,
        }),
    );

export const loginField = z
  .string({ error: "Loginni kiriting" })
  .trim()
  .toLowerCase()
  .min(1, { error: "Loginni kiriting" })
  .regex(LOGIN_RE, {
    error: "Login: 3–32 ta lotin kichik harf, raqam, nuqta, _ yoki - (harf/raqam bilan boshlanadi)",
  });

const uuid = (message: string) => z.guid({ error: message });

export const createStudentSchema = z.object({
  lastName: nameField("Familiya"),
  firstName: nameField("Ism"),
  login: loginField,
  classId: uuid("Sinfni tanlang"),
});
export type CreateStudentInput = z.input<typeof createStudentSchema>;

export const updateStudentSchema = z.object({
  studentId: uuid("O'quvchi topilmadi"),
  lastName: nameField("Familiya"),
  firstName: nameField("Ism"),
  classId: uuid("Sinfni tanlang"),
});
export type UpdateStudentInput = z.input<typeof updateStudentSchema>;

export const studentIdSchema = z.object({ studentId: uuid("O'quvchi topilmadi") });
export type StudentIdInput = z.input<typeof studentIdSchema>;

export const setStudentActiveSchema = z.object({
  studentId: uuid("O'quvchi topilmadi"),
  active: z.boolean(),
});
export type SetStudentActiveInput = z.input<typeof setStudentActiveSchema>;

export const checkLoginSchema = z.object({ login: z.string().max(64) });

/** Import: tekshiruv uchun xom qatorlar (fayldan o'qilgan). Server ularni QAYTA tekshiradi. */
const rawRow = z.object({
  rowNo: z.number().int().min(1).max(100_000),
  lastName: z.string().max(200),
  firstName: z.string().max(200),
  login: z.string().max(200),
  className: z.string().max(200),
});

export const commitImportSchema = z.object({
  /** Mijoz yaratgan idempotentlik kaliti: ikki marta bosilsa ham bitta import bajariladi. */
  batchId: uuid("Import kaliti noto'g'ri"),
  rows: z.array(rawRow).min(1, { error: "Import uchun qator yo'q" }).max(IMPORT_MAX_ROWS),
});
export type CommitImportInput = z.input<typeof commitImportSchema>;

/** Ro'yxat filtrlari (URL search params). */
export const studentListParamsSchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  class: z.guid().optional().catch(undefined),
  status: z.enum(["all", "active", "inactive"]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).optional().catch(undefined),
});
export type StudentListParams = z.output<typeof studentListParamsSchema>;
