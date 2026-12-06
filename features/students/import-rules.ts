import { LOGIN_RE, normalizeLogin } from "@/lib/auth/identifier";

import { NAME_RE, normalizeName } from "./name";

/**
 * O'quvchilarni ommaviy import qilish qoidalari (sof funksiyalar — server va testlar uchun).
 * Fayl qatori raqami (rowNo) — Excel'dagi qator raqami: sarlavha 1-qator, ma'lumot 2-qatordan.
 */

export const IMPORT_MAX_ROWS = 500;

export type ImportField = "lastName" | "firstName" | "login" | "className";

export const IMPORT_COLUMNS: readonly {
  field: ImportField;
  title: string;
  aliases: readonly string[];
}[] = [
  { field: "lastName", title: "Familiya", aliases: ["familiya", "lastname", "surname", "фамилия"] },
  { field: "firstName", title: "Ism", aliases: ["ism", "firstname", "name", "имя"] },
  { field: "login", title: "Login", aliases: ["login", "username", "логин"] },
  { field: "className", title: "Sinf", aliases: ["sinf", "class", "guruh", "класс", "группа"] },
];

export type RawImportRow = {
  rowNo: number;
  lastName: string;
  firstName: string;
  login: string;
  className: string;
};

export type ImportClass = { id: string; name: string; academicYear: string };

export type ImportIssue = { rowNo: number; field: ImportField | "row"; message: string };

export type ValidImportRow = {
  rowNo: number;
  lastName: string;
  firstName: string;
  login: string;
  classId: string;
  className: string;
};

function headerKey(value: string): string {
  return value.toLowerCase().replace(/[\s_'’ʻʼ`.-]/g, "");
}

/** Jadval (sarlavha + qatorlar) → xom qatorlar. Ustunlar tartibi ixtiyoriy, nomi bo'yicha topiladi. */
export function rowsFromTable(
  table: readonly (readonly string[])[],
): { ok: true; rows: RawImportRow[] } | { ok: false; error: string } {
  const headerIndex = table.findIndex((r) => r.some((c) => c.trim() !== ""));
  if (headerIndex === -1) return { ok: false, error: "Fayl bo'sh." };
  const header = table[headerIndex]!.map(headerKey);

  const positions = {} as Record<ImportField, number>;
  const missing: string[] = [];
  for (const col of IMPORT_COLUMNS) {
    const idx = header.findIndex((h) => col.aliases.includes(h));
    if (idx === -1) missing.push(col.title);
    positions[col.field] = idx;
  }
  if (missing.length > 0) {
    return {
      ok: false,
      error: `Sarlavhada ustun topilmadi: ${missing.join(", ")}. Namunaviy shablondan foydalaning.`,
    };
  }

  const rows: RawImportRow[] = [];
  for (let i = headerIndex + 1; i < table.length; i++) {
    const r = table[i]!;
    const get = (f: ImportField) => (r[positions[f]] ?? "").toString();
    const row: RawImportRow = {
      rowNo: i + 1,
      lastName: get("lastName"),
      firstName: get("firstName"),
      login: get("login"),
      className: get("className"),
    };
    // Butunlay bo'sh qatorlar (Excel oxiridagi) tashlab yuboriladi.
    if ([row.lastName, row.firstName, row.login, row.className].every((v) => v.trim() === ""))
      continue;
    rows.push(row);
  }
  if (rows.length === 0) return { ok: false, error: "Faylda o'quvchi qatorlari yo'q." };
  if (rows.length > IMPORT_MAX_ROWS) {
    return {
      ok: false,
      error: `Bir faylda ko'pi bilan ${IMPORT_MAX_ROWS} ta o'quvchi bo'lishi mumkin.`,
    };
  }
  return { ok: true, rows };
}

function classKey(value: string): string {
  return value.toLowerCase().replace(/[\s_.-]/g, "");
}

const YEAR_RE = /(\d{4}-\d{4})/;

/**
 * Sinf nomini topish: "7-A", "7 a", "7A" — bir xil. Bir xil nomli sinf bir necha o'quv yilida
 * bo'lsa, katakka yilni ham yozish mumkin: "7-A 2026-2027".
 */
export function matchClass(
  cell: string,
  classes: readonly ImportClass[],
): { ok: true; cls: ImportClass } | { ok: false; reason: "NOT_FOUND" | "AMBIGUOUS" } {
  const year = YEAR_RE.exec(cell)?.[1];
  const nameKey = classKey(cell.replace(YEAR_RE, "").replace(/[()]/g, ""));
  const found = classes.filter(
    (c) => classKey(c.name) === nameKey && (!year || c.academicYear === year),
  );
  if (found.length === 1) return { ok: true, cls: found[0]! };
  return { ok: false, reason: found.length === 0 ? "NOT_FOUND" : "AMBIGUOUS" };
}

/**
 * Har bir qator tekshiriladi; barcha xatolar (bir qatorda bir nechta bo'lishi mumkin) qaytariladi.
 *  - bo'sh maydonlar;
 *  - noto'g'ri ism/familiya va login formati;
 *  - faylning o'zida takrorlangan login (BARCHA takror qatorlar xato — qaysi biri to'g'riligini taxmin qilmaymiz);
 *  - tashkilotda band login (o'chirilgan o'quvchilarniki ham);
 *  - sinf topilmadi / bir nechta mos keldi / ruxsat yo'q (classes — foydalanuvchi boshqara oladigan sinflar).
 */
export function validateImportRows(
  rows: readonly RawImportRow[],
  ctx: { classes: readonly ImportClass[]; takenLogins: ReadonlySet<string> },
): { valid: ValidImportRow[]; issues: ImportIssue[] } {
  const issues: ImportIssue[] = [];
  const valid: ValidImportRow[] = [];

  const loginRows = new Map<string, number[]>();
  for (const r of rows) {
    const l = normalizeLogin(r.login);
    if (l) loginRows.set(l, [...(loginRows.get(l) ?? []), r.rowNo]);
  }

  for (const r of rows) {
    const rowIssues: ImportIssue[] = [];
    const add = (field: ImportIssue["field"], message: string) =>
      rowIssues.push({ rowNo: r.rowNo, field, message });

    const lastName = normalizeName(r.lastName);
    const firstName = normalizeName(r.firstName);
    const login = normalizeLogin(r.login);
    const classCell = r.className.trim();

    if (!lastName) add("lastName", "Familiya bo'sh");
    else if (!NAME_RE.test(lastName))
      add("lastName", "Familiyada faqat harf, bo'sh joy, apostrof va chiziqcha bo'lsin");

    if (!firstName) add("firstName", "Ism bo'sh");
    else if (!NAME_RE.test(firstName))
      add("firstName", "Ismda faqat harf, bo'sh joy, apostrof va chiziqcha bo'lsin");

    if (!login) {
      add("login", "Login bo'sh");
    } else if (!LOGIN_RE.test(login)) {
      add(
        "login",
        "Login: 3–32 ta lotin kichik harf, raqam, nuqta, _ yoki - (harf/raqam bilan boshlanadi)",
      );
    } else {
      const same = loginRows.get(login) ?? [];
      if (same.length > 1) {
        add("login", `"${login}" logini faylda takrorlangan (${same.join(", ")}-qatorlar)`);
      }
      if (ctx.takenLogins.has(login)) {
        add("login", `"${login}" logini band — tashkilotda bunday o'quvchi allaqachon bor`);
      }
    }

    let classId = "";
    let className = "";
    if (!classCell) {
      add("className", "Sinf bo'sh");
    } else {
      const m = matchClass(classCell, ctx.classes);
      if (m.ok) {
        classId = m.cls.id;
        className = m.cls.name;
      } else if (m.reason === "AMBIGUOUS") {
        add(
          "className",
          `"${classCell}" nomli bir nechta sinf bor — o'quv yilini ham yozing (masalan: ${classCell} 2026-2027)`,
        );
      } else {
        add(
          "className",
          `"${classCell}" sinfi topilmadi yoki unga o'quvchi qo'shishga ruxsatingiz yo'q`,
        );
      }
    }

    if (rowIssues.length > 0) issues.push(...rowIssues);
    else valid.push({ rowNo: r.rowNo, lastName, firstName, login, classId, className });
  }

  return { valid, issues };
}
