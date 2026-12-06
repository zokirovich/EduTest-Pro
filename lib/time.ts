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
