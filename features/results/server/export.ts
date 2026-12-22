import "server-only";

import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";

import { formatDuration } from "@/features/exam-taking/lib/result";
import { messages, t } from "@/lib/i18n";
import { fitText, pdfSafeText } from "@/lib/pdf/pdf-text";
import { toCsv } from "@/lib/spreadsheet/csv";
import type { CellValue } from "@/lib/spreadsheet/sanitize";
import { writeXlsx } from "@/lib/spreadsheet/xlsx";
import { formatDateTime } from "@/lib/time";

import type { ResultRow, ResultsStats } from "../schemas";

const rm = messages.results;

/*
 * Natijalar eksporti. Har bir matn katagi lib/spreadsheet/sanitize orqali formula-injection'dan
 * himoyalanadi (=, +, -, @, TAB, CR bilan boshlansa oldiga ' qo'yiladi). Sonlar son bo'lib qoladi —
 * Excel'da saralash/yig'indi ishlaydi.
 */

export const EXPORT_HEADER = [
  rm.colN,
  rm.colLastName,
  rm.colFirstName,
  rm.colLogin,
  rm.colClass,
  rm.colExam,
  rm.colCorrect,
  rm.colWrong,
  rm.colUnanswered,
  rm.colScore,
  rm.colMaxScore,
  rm.colPercent,
  rm.colTime,
  rm.colSubmitted,
  rm.colStatus,
] as const;

export function statusLabel(row: Pick<ResultRow, "passed" | "autoSubmitted">): string {
  const base = row.passed ? rm.statusPassed : rm.statusFailed;
  return row.autoSubmitted ? `${base} (${rm.statusExpired.toLowerCase()})` : base;
}

function nameParts(row: ResultRow): { last: string; first: string } {
  if (row.lastName || row.firstName)
    return { last: row.lastName ?? "", first: row.firstName ?? "" };
  return { last: row.fullName, first: "" };
}

export function exportRow(row: ResultRow): CellValue[] {
  const { last, first } = nameParts(row);
  return [
    row.n,
    last,
    first,
    row.login,
    row.className ?? "",
    row.examTitle,
    row.correct,
    row.wrong,
    row.unanswered,
    row.score,
    row.maxScore,
    row.percent,
    formatDuration(row.timeSpentSeconds),
    formatDateTime(row.submittedAt),
    statusLabel(row),
  ];
}

/** CSV bo'lagi: birinchisida BOM va sarlavha, keyingilarida faqat qatorlar. */
export function csvChunk(rows: readonly ResultRow[], first: boolean): string {
  const table = rows.map(exportRow);
  if (first) return toCsv([[...EXPORT_HEADER], ...table]);
  if (table.length === 0) return "";
  return toCsv(table).slice(1); // BOM faqat fayl boshida
}

export async function resultsXlsx(rows: readonly ResultRow[]): Promise<Uint8Array> {
  return writeXlsx([
    {
      name: rm.sheetName,
      rows: [[...EXPORT_HEADER], ...rows.map(exportRow)],
      widths: [5, 18, 16, 16, 9, 28, 8, 10, 9, 8, 10, 8, 14, 18, 18],
      header: true,
    },
  ]);
}

/* ------------------------------------------------------------------ */
/* PDF hisobot                                                         */
/* ------------------------------------------------------------------ */

export type PdfReportMeta = {
  generatedAt: Date;
  filters: string[];
  stats: ResultsStats;
  total: number;
  truncatedAt: number | null;
};

type Column = { title: string; width: number; align?: "right"; value: (r: ResultRow) => string };

const fmt = (n: number | null) => (n === null ? "—" : String(Math.round(n * 100) / 100));

const PDF_COLUMNS: Column[] = [
  { title: rm.colN, width: 28, align: "right", value: (r) => String(r.n) },
  {
    title: `${rm.colLastName} ${rm.colFirstName}`,
    width: 150,
    value: (r) =>
      r.lastName || r.firstName ? `${r.lastName ?? ""} ${r.firstName ?? ""}`.trim() : r.fullName,
  },
  { title: rm.colClass, width: 48, value: (r) => r.className ?? "—" },
  { title: rm.colExam, width: 150, value: (r) => r.examTitle },
  { title: rm.colCorrect, width: 44, align: "right", value: (r) => String(r.correct) },
  { title: rm.colWrong, width: 52, align: "right", value: (r) => String(r.wrong) },
  { title: rm.colUnanswered, width: 52, align: "right", value: (r) => String(r.unanswered) },
  {
    title: rm.colScore,
    width: 60,
    align: "right",
    value: (r) => `${fmt(r.score)}/${fmt(r.maxScore)}`,
  },
  { title: rm.colPercent, width: 44, align: "right", value: (r) => `${fmt(r.percent)}%` },
  {
    title: rm.colTime,
    width: 62,
    align: "right",
    value: (r) => formatDuration(r.timeSpentSeconds),
  },
  { title: rm.colSubmitted, width: 82, value: (r) => formatDateTime(r.submittedAt) },
];

const PAGE = { width: 842, height: 595 }; // A4 albom
const MARGIN = 28;
const ROW_H = 16;
const FONT_SIZE = 8;

export async function resultsPdf(
  rows: readonly ResultRow[],
  meta: PdfReportMeta,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(pdfSafeText(rm.pdfTitle));
  doc.setCreator("EduTest Pro");
  doc.setProducer("EduTest Pro");
  doc.setCreationDate(meta.generatedAt);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const supported = new Set(font.getCharacterSet());
  const safe = (s: string) => pdfSafeText(s, supported);

  const tableWidth = PDF_COLUMNS.reduce((a, c) => a + c.width, 0);
  const scale = (PAGE.width - MARGIN * 2) / tableWidth;
  const cols = PDF_COLUMNS.map((c) => ({ ...c, width: c.width * scale }));

  const pages: PDFPage[] = [];
  let page!: PDFPage;
  let y = 0;

  const text = (
    p: PDFPage,
    value: string,
    x: number,
    yy: number,
    f: PDFFont,
    size: number,
    color = rgb(0.1, 0.12, 0.16),
  ) => p.drawText(value, { x, y: yy, font: f, size, color });

  const drawHeaderRow = () => {
    page.drawRectangle({
      x: MARGIN,
      y: y - ROW_H + 4,
      width: PAGE.width - MARGIN * 2,
      height: ROW_H,
      color: rgb(0.92, 0.94, 0.97),
    });
    let x = MARGIN;
    for (const c of cols) {
      const label = fitText(safe(c.title), c.width - 6, (s) =>
        bold.widthOfTextAtSize(s, FONT_SIZE),
      );
      const w = bold.widthOfTextAtSize(label, FONT_SIZE);
      text(page, label, c.align === "right" ? x + c.width - 3 - w : x + 3, y - 8, bold, FONT_SIZE);
      x += c.width;
    }
    y -= ROW_H;
  };

  const newPage = () => {
    page = doc.addPage([PAGE.width, PAGE.height]);
    pages.push(page);
    y = PAGE.height - MARGIN;
    if (pages.length === 1) {
      text(page, safe(rm.pdfTitle), MARGIN, y - 14, bold, 16);
      y -= 30;
      const lines = [
        t("results.pdfGenerated", { date: formatDateTime(meta.generatedAt) }),
        meta.filters.length > 0
          ? t("results.pdfFilters", { filters: meta.filters.join("; ") })
          : rm.pdfNoFilters,
        t("results.pdfStats", {
          count: meta.total,
          avg: fmt(meta.stats.avgScore),
          avgPercent: fmt(meta.stats.avgPercent),
          min: fmt(meta.stats.minScore),
          max: fmt(meta.stats.maxScore),
          passed: meta.stats.passed,
        }),
      ];
      if (meta.truncatedAt !== null) lines.push(t("results.pdfTruncated", { n: meta.truncatedAt }));
      for (const line of lines) {
        const fitted = fitText(safe(line), PAGE.width - MARGIN * 2, (s) =>
          font.widthOfTextAtSize(s, 9),
        );
        text(page, fitted, MARGIN, y - 9, font, 9, rgb(0.3, 0.33, 0.4));
        y -= 13;
      }
      y -= 8;
    }
    drawHeaderRow();
  };

  newPage();
  rows.forEach((r, i) => {
    if (y - ROW_H < MARGIN + 14) newPage();
    if (i % 2 === 1) {
      page.drawRectangle({
        x: MARGIN,
        y: y - ROW_H + 4,
        width: PAGE.width - MARGIN * 2,
        height: ROW_H,
        color: rgb(0.97, 0.98, 0.99),
      });
    }
    let x = MARGIN;
    for (const c of cols) {
      const value = fitText(safe(c.value(r)), c.width - 6, (s) =>
        font.widthOfTextAtSize(s, FONT_SIZE),
      );
      const w = font.widthOfTextAtSize(value, FONT_SIZE);
      const color = c === cols[8] && !r.passed ? rgb(0.7, 0.1, 0.1) : undefined;
      text(
        page,
        value,
        c.align === "right" ? x + c.width - 3 - w : x + 3,
        y - 8,
        font,
        FONT_SIZE,
        color,
      );
      x += c.width;
    }
    y -= ROW_H;
  });

  pages.forEach((p, i) => {
    const label = safe(t("results.pdfPage", { page: i + 1, pages: pages.length }));
    const w = font.widthOfTextAtSize(label, 8);
    p.drawText(label, {
      x: PAGE.width - MARGIN - w,
      y: MARGIN - 12,
      font,
      size: 8,
      color: rgb(0.45, 0.48, 0.55),
    });
  });

  return doc.save();
}
