import "server-only";

import { messages } from "@/lib/i18n";
import { toCsv } from "@/lib/spreadsheet/csv";
import { writeXlsx } from "@/lib/spreadsheet/xlsx";

import { IMPORT_COLUMNS, IMPORT_MAX_ROWS } from "../import-rules";

const im = messages.importStudents;
const sm = messages.students;

export const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const CSV_MIME = "text/csv; charset=utf-8";

export type ClassForGuide = { name: string; academicYear: string };

/** Namunaviy shablon: 1-varaq — faqat sarlavha (namunalar tasodifan import qilinmasin), 2-varaq — yo'riqnoma. */
export async function importTemplateXlsx(classes: readonly ClassForGuide[]): Promise<Uint8Array> {
  const header = IMPORT_COLUMNS.map((c) => c.title);
  const guide: (string | number)[][] = [
    [im.guideSheet],
    [""],
    ["1. \"O'quvchilar\" varag'ini to'ldiring: har bir qator — bitta o'quvchi."],
    ["2. Familiya va Ism — harflar, bo'sh joy, apostrof (o', g') va chiziqcha."],
    [
      "3. Login — 3–32 ta lotin kichik harf, raqam, nuqta, _ yoki -. Tashkilot ichida takrorlanmasin.",
    ],
    ["4. Sinf — quyidagi ro'yxatdagi nom aynan shunday (masalan: 7-A)."],
    [`5. Bir faylda ko'pi bilan ${IMPORT_MAX_ROWS} ta o'quvchi. Parollarni tizim o'zi yaratadi.`],
    [""],
    ["Namuna:"],
    header,
    ["Karimova", "Madina", "madina.karimova", classes[0]?.name ?? "7-A"],
    [""],
    ["Sizga ruxsat etilgan sinflar:", "O'quv yili"],
    ...classes.map((c) => [c.name, c.academicYear]),
  ];
  return writeXlsx([
    { name: "O'quvchilar", rows: [header], widths: [22, 18, 22, 14], header: true },
    { name: im.guideSheet, rows: guide, widths: [60, 18, 22, 14] },
  ]);
}

export function importTemplateCsv(): string {
  return toCsv([IMPORT_COLUMNS.map((c) => c.title)]);
}

export type Credential = {
  lastName: string;
  firstName: string;
  className: string;
  login: string;
  password: string;
};

/** O'quvchilarga tarqatish uchun login/parol ro'yxati. */
export async function credentialsXlsx(
  orgSlug: string,
  rows: readonly Credential[],
): Promise<Uint8Array> {
  return writeXlsx([
    {
      name: im.credentialsSheet,
      header: true,
      widths: [5, 20, 16, 10, 18, 22, 18],
      rows: [
        [im.colNo, sm.lastName, sm.firstName, sm.class, im.colOrg, sm.login, im.colPassword],
        ...rows.map((r, i) => [
          i + 1,
          r.lastName,
          r.firstName,
          r.className,
          orgSlug,
          r.login,
          r.password,
        ]),
      ],
    },
  ]);
}

export type ExportRow = {
  fullName: string;
  login: string;
  className: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
};

function exportTable(rows: readonly ExportRow[]): (string | number)[][] {
  return [
    [im.colNo, sm.colName, sm.colLogin, sm.colClass, sm.colStatus],
    ...rows.map((r, i) => [
      i + 1,
      r.fullName,
      r.login,
      r.className ?? "",
      !r.isActive ? sm.statusInactive : r.mustChangePassword ? sm.mustChange : sm.statusActive,
    ]),
  ];
}

export async function studentsXlsx(rows: readonly ExportRow[]): Promise<Uint8Array> {
  return writeXlsx([
    { name: sm.title, rows: exportTable(rows), widths: [5, 32, 22, 14, 24], header: true },
  ]);
}

export function studentsCsv(rows: readonly ExportRow[]): string {
  return toCsv(exportTable(rows));
}

/** Fayl nomi: lotin harf/raqam/chiziqcha (Content-Disposition uchun xavfsiz). */
export function safeFileName(base: string, ext: "xlsx" | "csv"): string {
  const stamp = new Date().toISOString().slice(0, 10);
  const clean = base.replace(/[^a-zA-Z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "fayl";
  return `${clean}-${stamp}.${ext}`;
}
