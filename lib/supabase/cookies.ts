import type { CookieOptions } from "@supabase/ssr";

/**
 * Sessiya cookie'lari uchun qat'iy sozlamalar:
 *  - httpOnly: JavaScript (XSS) tokenni o'qiy olmaydi. Autentifikatsiya faqat serverda bajariladi.
 *  - secure: production'da faqat HTTPS orqali yuboriladi.
 *  - sameSite=lax: boshqa saytdan yuborilgan POST so'rovlarga cookie qo'shilmaydi (CSRF).
 */
export const SESSION_COOKIE_OPTIONS: CookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
};

export function hardenCookieOptions(options: CookieOptions | undefined): CookieOptions {
  return { ...options, ...SESSION_COOKIE_OPTIONS };
}
