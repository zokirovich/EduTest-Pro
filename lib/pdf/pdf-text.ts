/**
 * PDF standart shriftlari (Helvetica, WinAnsi kodlash) faqat lotin-1 belgilarini chiza oladi.
 * O'zbek lotin yozuvidagi maxsus apostroflar (oʻ, gʻ, ʼ) va kirill harflari xavfsiz ko'rinishga
 * o'tkaziladi — PDF yaratish hech qachon "belgi kodlanmaydi" xatosi bilan yiqilmaydi.
 */
const APOSTROPHES = /[ʻʼ‘’`´ʹ]/g;
const QUOTES = /[“”„«»]/g;
const DASHES = /[‒–—―−]/g;
const SPACES = /[  -​  　\t]/g;
const CONTROL = /[\u0000-\u001F\u007F-\u009F]/g;

// O'zbek va rus kirill yozuvi → lotin (O'zbekiston lotin alifbosi qoidalari bo'yicha).
const CYRILLIC: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  е: "e",
  ё: "yo",
  ж: "j",
  з: "z",
  и: "i",
  й: "y",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "x",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "sh",
  ъ: "'",
  ы: "i",
  ь: "",
  э: "e",
  ю: "yu",
  я: "ya",
  ў: "o'",
  қ: "q",
  ғ: "g'",
  ҳ: "h",
};

function transliterate(ch: string): string | null {
  const lower = ch.toLowerCase();
  const mapped = CYRILLIC[lower];
  if (mapped === undefined) return null;
  if (ch === lower || mapped.length === 0) return mapped;
  return mapped.charAt(0).toUpperCase() + mapped.slice(1);
}

/**
 * Matnni berilgan belgilar to'plamida chiziladigan ko'rinishga keltiradi.
 * `supported` — shrift qo'llaydigan kod nuqtalari (pdf-lib: font.getCharacterSet()).
 */
export function pdfSafeText(value: string, supported?: ReadonlySet<number>): string {
  const normalized = value
    .normalize("NFC")
    .replace(APOSTROPHES, "'")
    .replace(QUOTES, '"')
    .replace(DASHES, "-")
    .replace(SPACES, " ")
    .replace(CONTROL, "")
    .replace(/…/g, "...");
  let out = "";
  for (const ch of normalized) {
    const cp = ch.codePointAt(0) ?? 63;
    if (supported ? supported.has(cp) : cp >= 0x20 && cp <= 0xff) {
      out += ch;
      continue;
    }
    const t = transliterate(ch);
    out += t ?? "?";
  }
  return out;
}

/** Ustunga sig'magan matnni "…" o'rniga "..." bilan qisqartirish (kenglik o'lchovchi tashqaridan). */
export function fitText(text: string, maxWidth: number, measure: (s: string) => number): string {
  if (measure(text) <= maxWidth) return text;
  const ellipsis = "...";
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measure(text.slice(0, mid) + ellipsis) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return lo === 0 ? "" : text.slice(0, lo).trimEnd() + ellipsis;
}
