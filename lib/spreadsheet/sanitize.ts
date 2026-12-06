/**
 * CSV/Excel formula-injection (CSV injection) himoyasi.
 *
 * Excel/LibreOffice/Google Sheets `=`, `+`, `-`, `@` (shuningdek TAB va CR) bilan
 * boshlanadigan katakni formula sifatida bajaradi: `=HYPERLINK("http://yomon.uz", "bosing")`
 * yoki `=cmd|' /C calc'!A0` kabi. Eksport qilinadigan HAR BIR matn shu funksiyadan o'tadi:
 * xavfli boshlanishning oldiga apostrof (') qo'yiladi — jadval uni oddiy matn deb ko'rsatadi.
 * (OWASP "CSV Injection" tavsiyasi.)
 */
const FORMULA_START = /^[=+\-@\t\r]/;

export function escapeFormula(value: string): string {
  return FORMULA_START.test(value) ? `'${value}` : value;
}

/** Katak qiymati: son — o'zgarmaydi; null/undefined — bo'sh; matn — himoyalangan. */
export type CellValue = string | number | null | undefined;

export function safeCell(value: CellValue): string | number {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? value : "";
  return escapeFormula(value);
}
