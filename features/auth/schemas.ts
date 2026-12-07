import { z } from "zod";

import { LOGIN_RE, ORG_SLUG_RE } from "@/lib/auth/identifier";
import { newPasswordSchema, passwordContainsIdentity } from "@/lib/auth/password";

const optionalTrimmed = (max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().trim().max(max).optional(),
  );

export const loginSchema = z.object({
  identifier: z
    .string({ error: "Login yoki emailni kiriting" })
    .trim()
    .min(1, { error: "Login yoki emailni kiriting" })
    .max(254),
  orgSlug: optionalTrimmed(50),
  // Kirishda parol qoidasi tekshirilmaydi (eski/vaqtinchalik parollar ham kirishi kerak).
  password: z.string({ error: "Parolni kiriting" }).min(1, { error: "Parolni kiriting" }).max(200),
  next: optionalTrimmed(512),
});
export type LoginInput = z.input<typeof loginSchema>;

export const registerSchema = z
  .object({
    fullName: z
      .string({ error: "Ism-familiyani kiriting" })
      .trim()
      .min(3, { error: "Ism-familiya kamida 3 belgi" })
      .max(100),
    email: z
      .string({ error: "Emailni kiriting" })
      .trim()
      .toLowerCase()
      .pipe(z.email({ error: "Email noto'g'ri" }).max(254)),
    orgName: z
      .string({ error: "Maktab yoki markaz nomini kiriting" })
      .trim()
      .min(2, { error: "Nom kamida 2 belgi" })
      .max(200),
    orgSlug: z.string({ error: "Maktab kodini kiriting" }).trim().toLowerCase().regex(ORG_SLUG_RE, {
      error: "Kod: 3–50 ta lotin harf, raqam yoki chiziqcha (masalan: toshkent-5-maktab)",
    }),
    login: z
      .string({ error: "Loginni kiriting" })
      .trim()
      .toLowerCase()
      .regex(LOGIN_RE, { error: "Login: 3–32 ta lotin harf, raqam, nuqta, _ yoki -" }),
    password: newPasswordSchema,
    passwordConfirm: z.string(),
  })
  .superRefine((v, ctx) => {
    if (v.password !== v.passwordConfirm) {
      ctx.addIssue({ code: "custom", path: ["passwordConfirm"], message: "Parollar mos emas" });
    }
    if (passwordContainsIdentity(v.password, v.login, v.email.split("@")[0], v.orgSlug)) {
      ctx.addIssue({
        code: "custom",
        path: ["password"],
        message: "Parolda login, email yoki maktab kodi bo'lmasin",
      });
    }
  });
export type RegisterInput = z.input<typeof registerSchema>;

export const changePasswordSchema = z
  .object({
    currentPassword: z
      .string({ error: "Joriy parolni kiriting" })
      .min(1, { error: "Joriy parolni kiriting" })
      .max(200),
    newPassword: newPasswordSchema,
    newPasswordConfirm: z.string(),
  })
  .superRefine((v, ctx) => {
    if (v.newPassword !== v.newPasswordConfirm) {
      ctx.addIssue({ code: "custom", path: ["newPasswordConfirm"], message: "Parollar mos emas" });
    }
    if (v.newPassword === v.currentPassword) {
      ctx.addIssue({
        code: "custom",
        path: ["newPassword"],
        message: "Yangi parol joriy paroldan farq qilsin",
      });
    }
  });
export type ChangePasswordInput = z.input<typeof changePasswordSchema>;

export const resetStudentPasswordSchema = z.object({
  studentId: z.guid({ error: "O'quvchi noto'g'ri tanlangan" }),
});
export type ResetStudentPasswordInput = z.input<typeof resetStudentPasswordSchema>;
