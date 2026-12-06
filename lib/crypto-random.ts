/**
 * Kriptografik xavfsiz tasodifiy funksiyalar (Web Crypto: Node 20+, Edge, brauzer).
 * Math.random() savol/variant generatsiyasida ISHLATILMAYDI — u bashorat qilinadi.
 */

const UINT32_RANGE = 0x1_0000_0000; // 2^32

function getCrypto(): Crypto {
  const c = globalThis.crypto;
  if (!c?.getRandomValues) {
    throw new Error("Web Crypto API mavjud emas (Node.js 20+ talab qilinadi)");
  }
  return c;
}

/**
 * [0, maxExclusive) oralig'ida tekis taqsimlangan butun son.
 * Rejection sampling: modulo bias'ni yo'qotadi.
 */
export function secureRandomInt(maxExclusive: number): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0 || maxExclusive > UINT32_RANGE) {
    throw new RangeError(
      `maxExclusive 1..2^32 oralig'idagi butun son bo'lishi kerak: ${maxExclusive}`,
    );
  }
  if (maxExclusive === 1) return 0;

  const limit = UINT32_RANGE - (UINT32_RANGE % maxExclusive);
  const buf = new Uint32Array(1);
  const crypto = getCrypto();
  // limit dan katta qiymatlar tashlab yuboriladi (o'rtacha < 2 urinish).
  for (;;) {
    crypto.getRandomValues(buf);
    const value = buf[0]!;
    if (value < limit) return value % maxExclusive;
  }
}

/** Fisher–Yates aralashtirish; asl massiv o'zgarmaydi. */
export function secureShuffle<T>(items: readonly T[]): T[] {
  const result = items.slice();
  for (let i = result.length - 1; i > 0; i--) {
    const j = secureRandomInt(i + 1);
    const tmp = result[i]!;
    result[i] = result[j]!;
    result[j] = tmp;
  }
  return result;
}

/** Takrorlanmaydigan k ta element (tartibi ham tasodifiy). */
export function secureSample<T>(items: readonly T[], k: number): T[] {
  if (!Number.isInteger(k) || k < 0)
    throw new RangeError(`k manfiy bo'lmagan butun son bo'lishi kerak: ${k}`);
  if (k > items.length) {
    throw new RangeError(`Tanlash uchun yetarli element yo'q: kerak ${k}, mavjud ${items.length}`);
  }
  // Qisman Fisher–Yates: faqat k qadam.
  const pool = items.slice();
  for (let i = 0; i < k; i++) {
    const j = i + secureRandomInt(pool.length - i);
    const tmp = pool[i]!;
    pool[i] = pool[j]!;
    pool[j] = tmp;
  }
  return pool.slice(0, k);
}

/** URL-xavfsiz tasodifiy token (base64url, padding'siz). Standart: 32 bayt = 256 bit. */
export function secureToken(bytes = 32): string {
  if (!Number.isInteger(bytes) || bytes < 16 || bytes > 1024) {
    throw new RangeError("Token uzunligi 16..1024 bayt bo'lishi kerak");
  }
  const buf = new Uint8Array(bytes);
  getCrypto().getRandomValues(buf);
  let binary = "";
  for (const b of buf) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Odam o'qiy oladigan vaqtinchalik parol/kod (chalkash belgilarsiz: 0/O, 1/l/I yo'q). */
export function secureReadableCode(length = 10): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  if (!Number.isInteger(length) || length < 6 || length > 128) {
    throw new RangeError("Kod uzunligi 6..128 bo'lishi kerak");
  }
  let out = "";
  for (let i = 0; i < length; i++) out += alphabet[secureRandomInt(alphabet.length)];
  return out;
}

/**
 * Vaqtinchalik parol: 10 ta o'qilishi oson belgi (≈57 bit), kamida bitta harf va bitta raqam.
 * Parol qoidalariga (newPasswordSchema) har doim mos keladi; o'quvchi birinchi kirishda almashtiradi.
 */
export function generateTemporaryPassword(length = 10): string {
  if (length < 8) throw new RangeError("Vaqtinchalik parol kamida 8 belgi bo'lishi kerak");
  for (;;) {
    const p = secureReadableCode(length);
    if (/\d/.test(p) && /[A-Za-z]/.test(p)) return p;
  }
}
