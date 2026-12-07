/** Loyiha bo'yicha yagona vaqt zonasi. Bazada vaqt har doim UTC (timestamptz) saqlanadi. */
export const APP_TIME_ZONE = "Asia/Tashkent";
export const APP_LOCALE = "uz-Latn-UZ";

const dateTimeFormatter = new Intl.DateTimeFormat(APP_LOCALE, {
  timeZone: APP_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const dateFormatter = new Intl.DateTimeFormat(APP_LOCALE, {
  timeZone: APP_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function toDate(value: Date | string | number): Date {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) throw new RangeError(`Noto'g'ri sana: ${String(value)}`);
  return d;
}

/** Masalan: 04.12.2026, 11:29 (Toshkent vaqti). */
export function formatDateTime(value: Date | string | number): string {
  return dateTimeFormatter.format(toDate(value));
}

/** Masalan: 04.12.2026 (Toshkent vaqti). */
export function formatDate(value: Date | string | number): string {
  return dateFormatter.format(toDate(value));
}

/** Qolgan vaqtni "MM:SS" yoki "H:MM:SS" ko'rinishida (manfiy bo'lsa 00:00). */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * Joriy o'quv yili (Toshkent vaqti bo'yicha): sentyabrdan boshlab yangi yil.
 * 2026-12-06 → "2026-2027", 2027-05-20 → "2026-2027", 2027-09-01 → "2027-2028".
 */
export function currentAcademicYear(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: APP_TIME_ZONE,
    year: "numeric",
    month: "numeric",
  }).formatToParts(now);
  const year = Number(parts.find((p) => p.type === "year")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value);
  const start = month >= 9 ? year : year - 1;
  return `${start}-${start + 1}`;
}

const inputPartsFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: APP_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function wallClock(date: Date): { y: number; mo: number; d: number; h: number; mi: number } {
  const parts = inputPartsFormatter.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value);
  return { y: get("year"), mo: get("month"), d: get("day"), h: get("hour"), mi: get("minute") };
}

/** UTC vaqt → `<input type="datetime-local">` qiymati Toshkent vaqtida: "2026-12-10T09:00". */
export function isoToTashkentInput(value: Date | string | number): string {
  const w = wallClock(toDate(value));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${w.y}-${p(w.mo)}-${p(w.d)}T${p(w.h)}:${p(w.mi)}`;
}

/**
 * `<input type="datetime-local">` qiymati (Toshkent vaqti) → ISO (UTC). Noto'g'ri bo'lsa null.
 * Zona siljishi Intl orqali hisoblanadi (qo'lda "+5" yozilmagan).
 */
export function tashkentInputToIso(value: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::00)?$/.exec(value.trim());
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number];
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const w = wallClock(new Date(guess));
  const offset = Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi) - guess;
  const result = new Date(guess - offset);
  // 31-fevral kabi mavjud bo'lmagan sanalar qaytib bir xil bo'lmaydi
  return isoToTashkentInput(result) === value.trim().slice(0, 16) ? result.toISOString() : null;
}
