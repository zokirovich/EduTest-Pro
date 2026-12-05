import { parsePublicEnv, type PublicEnv } from "./schema";

let cached: PublicEnv | undefined;

/**
 * Brauzer va serverda ishlatsa bo'ladigan ochiq o'zgaruvchilar.
 * Next.js NEXT_PUBLIC_* qiymatlarini faqat to'g'ridan-to'g'ri `process.env.X`
 * ko'rinishida yozilganda bundle'ga joylaydi, shuning uchun har biri alohida yozilgan.
 */
export function publicEnv(): PublicEnv {
  cached ??= parsePublicEnv({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
  });
  return cached;
}
