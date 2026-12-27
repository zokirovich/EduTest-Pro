import { TRANSIENT_HTTP_STATUSES } from "./fetch-retry";

/**
 * Supabase javoblarini tasniflash va yozuvlarni xavfsiz qayta urinish.
 *
 * "Vaqtinchalik" (transient) xato — javob kelmagan (tarmoq uzildi) yoki shlyuzdan kelgan: so'rov
 * serverda bajarilgan-bajarilmagani NOMA'LUM. Shuning uchun yozuvni ko'r-ko'rona qayta yuborish
 * mumkin emas — faqat idempotentlik kaliti bilan (oldindan yaratilgan ID) yoki natijani o'qib
 * tekshirgandan keyin (`writeVerified`).
 */

export type AuthErrorLike =
  { name?: string; message?: string; status?: number; code?: string } | null | undefined;
export type PgResultLike = { error: { code?: string; message?: string } | null; status?: number };

/**
 * auth-js: `AuthRetryableFetchError` — javob yo'q (status 0) yoki 502/503/504;
 * `AuthUnknownError` — javob JSON emas (proksi/Cloudflare sahifasi yoki uzilgan tana).
 */
/**
 * Supabase Auth limiti oshdi: HTTP 429 / `over_request_rate_limit` (masalan, imtihon boshida butun
 * sinf bir vaqtda kirganda). So'rov serverda BAJARILMAGAN — qayta urinish xavfsiz. Bu "noto'g'ri
 * parol" ham, "tizimga kirmagan" ham emas.
 */
export function isRateLimitedAuthError(error: AuthErrorLike): boolean {
  if (!error) return false;
  return error.status === 429 || error.code === "over_request_rate_limit";
}

export function isTransientAuthError(error: AuthErrorLike): boolean {
  if (!error) return false;
  if (isRateLimitedAuthError(error)) return true;
  if (error.name === "AuthRetryableFetchError" || error.name === "AuthUnknownError") return true;
  return (
    typeof error.status === "number" &&
    (error.status === 0 || TRANSIENT_HTTP_STATUSES.has(error.status))
  );
}

/** postgrest-js: tarmoq xatosida `status: 0` ("TypeError: fetch failed"); shlyuz xatolari 502/503/504/52x. */
export function isTransientPgResult(res: PgResultLike): boolean {
  if (!res.error) return false;
  return (
    typeof res.status === "number" && (res.status === 0 || TRANSIENT_HTTP_STATUSES.has(res.status))
  );
}

export type RetryOptions = {
  /** Jami urinishlar soni (birinchisi bilan). */
  attempts?: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
};

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * `op` ni vaqtinchalik xatoda qayta bajaradi (standart: 4 urinish, 0.5s → 1s → 2s kutish).
 * FAQAT idempotent amallar uchun. `uncertain` — kamida bitta urinish noma'lum holatda tugagan
 * (masalan, keyingi "takroriy kalit" xatosini o'sha urinishimiz keltirib chiqargan bo'lishi mumkin).
 */
export async function retryTransient<T>(
  op: () => PromiseLike<T>,
  isTransient: (result: T) => boolean,
  { attempts = 4, baseDelayMs = 500, sleep = defaultSleep }: RetryOptions = {},
): Promise<{ result: T; uncertain: boolean; attempts: number }> {
  let uncertain = false;
  for (let attempt = 1; ; attempt++) {
    const result = await op();
    const transient = isTransient(result);
    if (!transient || attempt >= attempts)
      return { result, uncertain: uncertain || transient, attempts: attempt };
    uncertain = true;
    await sleep(baseDelayMs * 2 ** (attempt - 1));
  }
}

/**
 * Idempotent BO'LMAGAN yozuvni xavfsiz qayta urinish (masalan, bir nechta qator qo'shadigan RPC).
 * Vaqtinchalik xatodan keyin — va noma'lum urinishdan keyingi aniq xatodan keyin ham — avval `verify`
 * (o'qish) bilan yozuv allaqachon bajarilganmi tekshiriladi:
 *   true  → bajarilgan: muvaffaqiyat (takroriy yozuv yuborilmaydi);
 *   false → aniq bajarilmagan: qayta yuboriladi;
 *   null  → aniqlab bo'lmadi: qayta yuboriladi (bajarilgan bo'lsa, yozuvning o'zi takroriy kalit
 *           xatosi bilan rad etadi va keyingi tekshiruv buni aniqlaydi).
 * `uncertain: true` qaytsa, holat noma'lum — chaqiruvchi kompensatsiya qilishi kerak.
 */
export async function writeVerified<T extends PgResultLike>(
  write: () => PromiseLike<T>,
  verify: () => Promise<boolean | null>,
  { attempts = 4, baseDelayMs = 500, sleep = defaultSleep }: RetryOptions = {},
): Promise<
  { applied: true; result: T | null } | { applied: false; result: T; uncertain: boolean }
> {
  let hadTransient = false; // biror urinish noma'lum tugagan (u kechikib bajarilishi ham mumkin)
  let unknown = false; // oxirgi tekshiruv natijani aniqlay olmadi
  for (let attempt = 1; ; attempt++) {
    const result = await write();
    if (!result.error) return { applied: true, result };
    const transient = isTransientPgResult(result);
    if (transient) hadTransient = true;
    if (hadTransient) {
      const done = await verify();
      if (done === true) return { applied: true, result: null };
      unknown = done === null;
    }
    if (!transient || attempt >= attempts) return { applied: false, result, uncertain: unknown };
    await sleep(baseDelayMs * 2 ** (attempt - 1));
  }
}
