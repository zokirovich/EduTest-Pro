import { z } from "zod";

const YEAR_RE = /^(\d{4})-(\d{4})$/;

const academicYear = z
  .string({ error: "O'quv yilini kiriting" })
  .trim()
  .regex(YEAR_RE, { error: "O'quv yili: 2026-2027 ko'rinishida" })
  .refine(
    (v) => {
      const m = YEAR_RE.exec(v);
      return (
        Boolean(m) &&
        Number(m![2]) === Number(m![1]) + 1 &&
        Number(m![1]) >= 2000 &&
        Number(m![1]) <= 2100
      );
    },
    { error: "O'quv yili ketma-ket ikki yil bo'lsin (masalan: 2026-2027)" },
  );

/** Formadan bo'sh satr keladi — "tanlanmagan" degani. */
const optionalUuid = z.preprocess(
  (v) => (v === "" || v === null ? undefined : v),
  z.uuid({ error: "Noto'g'ri tanlov" }).optional(),
);

const grade = z.preprocess(
  (v) => (v === "" || v === null || v === undefined ? undefined : Number(v)),
  z
    .number({ error: "Sinf darajasi 1–12 oralig'ida" })
    .int({ error: "Sinf darajasi butun son" })
    .min(1, { error: "Sinf darajasi 1–12 oralig'ida" })
    .max(12, { error: "Sinf darajasi 1–12 oralig'ida" })
    .optional(),
);

const classFields = {
  name: z
    .string({ error: "Sinf nomini kiriting" })
    .trim()
    .min(1, { error: "Sinf nomini kiriting" })
    .max(50, { error: "Nom 50 belgidan oshmasin" }),
  grade,
  academicYear,
  teacherId: optionalUuid,
};

export const createClassSchema = z.object(classFields);
export type CreateClassInput = z.input<typeof createClassSchema>;

export const updateClassSchema = z.object({
  classId: z.uuid({ error: "Sinf topilmadi" }),
  ...classFields,
});
export type UpdateClassInput = z.input<typeof updateClassSchema>;

export const classIdSchema = z.object({ classId: z.uuid({ error: "Sinf topilmadi" }) });
export type ClassIdInput = z.input<typeof classIdSchema>;

export const classListParamsSchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).optional().catch(undefined),
});
export type ClassListParams = z.output<typeof classListParamsSchema>;
