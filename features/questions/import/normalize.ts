/**
 * Matnni solishtirish uchun normallashtirish. Bazadagi `private.question_text_hash()` bilan
 * AYNAN bir xil qoidalar (supabase/migrations/20261209000000_question_bank.sql):
 *   1. Unicode NFC;
 *   2. kichik harf;
 *   3. apostrof turlari (U+2018, U+2019, U+02BB, U+02BC, `, U+00B4, U+2032) -> ';
 *   4. bo'sh joylar (tab, \n, \v, \f, \r, probel, NBSP, U+2007, U+202F) -> bitta probel;
 *      boshi/oxiri kesiladi. Ro'yxat SQL bilan aynan bir xil bo'lishi uchun JS'ning `\s` ishlatilmaydi.
 */
const APOSTROPHES = /[\u2018\u2019\u02BB\u02BC\u0060\u00B4\u2032]/g;
const SPACES = /[\t\n\v\f\r \u00A0\u2007\u202F]+/g;

export function normalizeApostrophes(value: string): string {
  return value.replace(APOSTROPHES, "'");
}

export function normalizeForHash(text: string): string {
  return normalizeApostrophes(text.normalize("NFC").toLowerCase())
    .replace(SPACES, " ")
    .replace(/^ | $/g, "");
}
