/**
 * "Server bilan aloqa yo'q" — Supabase'ga so'rov javobsiz qoldi (tarmoq uzildi, shlyuz xatosi).
 *
 * Bu "tizimga kirmagan" bilan BIR XIL EMAS: sessiya joyida, faqat hozir tekshirib bo'lmadi.
 * Shuning uchun foydalanuvchini /login ga yubormaymiz (maktab Wi-Fi'si bir lahza uzilsa, o'qituvchi
 * yoki o'quvchi chiqib ketmasin) — xato sahifasi "Qayta urinish" tugmasi bilan ko'rsatiladi.
 *
 * `digest` — Next.js xato chegarasiga (app/error.tsx) xato turini production'da ham yetkazish uchun:
 * production'da xato matni brauzerga yuborilmaydi, `digest` esa yuboriladi.
 */
export const UNAVAILABLE_DIGEST = "EDUTEST_UNAVAILABLE";

export class ServiceUnavailableError extends Error {
  readonly digest = UNAVAILABLE_DIGEST;

  constructor(what: string) {
    super(`Supabase bilan aloqa yo'q: ${what}`);
    this.name = "ServiceUnavailableError";
  }
}

export function isServiceUnavailableError(err: unknown): boolean {
  return (
    err instanceof ServiceUnavailableError ||
    (typeof err === "object" &&
      err !== null &&
      (err as { digest?: unknown }).digest === UNAVAILABLE_DIGEST)
  );
}
