import { z } from "zod";

export const PASSWORD_MIN = 8;
/** bcrypt 72 baytdan uzun qismini e'tiborsiz qoldiradi. */
export const PASSWORD_MAX = 72;

/** Yangi parol talablari (o'quvchi, o'qituvchi, admin uchun bir xil). */
export const newPasswordSchema = z
  .string({ error: "Parolni kiriting" })
  .min(PASSWORD_MIN, { error: `Parol kamida ${PASSWORD_MIN} belgidan iborat bo'lsin` })
  .max(PASSWORD_MAX, { error: `Parol ${PASSWORD_MAX} belgidan oshmasin` })
  .refine((v) => /[A-Za-z]/.test(v), { error: "Parolda kamida bitta harf bo'lsin" })
  .refine((v) => /\d/.test(v), { error: "Parolda kamida bitta raqam bo'lsin" })
  .refine((v) => !/\s/.test(v), { error: "Parolda bo'sh joy bo'lmasin" });

/** Login yoki tashkilot nomini o'z ichiga olgan parol rad etiladi. */
export function passwordContainsIdentity(
  password: string,
  ...parts: (string | null | undefined)[]
): boolean {
  const p = password.toLowerCase();
  return parts.some((part) => {
    const v = (part ?? "").toLowerCase().trim();
    return v.length >= 3 && p.includes(v);
  });
}
