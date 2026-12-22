import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";

import { readXlsx } from "@/lib/spreadsheet/xlsx";

import {
  discriminationLevel,
  formatIndex,
  itemFlags,
  needsAttention,
  sharePercent,
} from "./lib/analysis";
import { describeFilters } from "./lib/filters-text";
import { sortHref } from "./lib/sort";
import {
  filtersFromParams,
  paramsToQuery,
  resultsParamsSchema,
  type ItemAnalysisItem,
  type ResultRow,
} from "./schemas";
import { csvChunk, EXPORT_HEADER, exportRow, resultsPdf, resultsXlsx } from "./server/export";

const EXAM = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CLASS = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function row(i: number, over: Partial<ResultRow> = {}): ResultRow {
  return {
    n: i,
    attemptId: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    studentId: `10000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    examId: EXAM,
    firstName: `Ism${i}`,
    lastName: `Familiya${String(i).padStart(2, "0")}`,
    fullName: `Familiya${i} Ism${i}`,
    login: `s.${i}`,
    classId: CLASS,
    className: "9-A",
    examTitle: "Matematika",
    attemptNo: 1,
    correct: 3,
    wrong: 1,
    unanswered: 1,
    total: 5,
    score: 6,
    maxScore: 10,
    percent: 60,
    passed: true,
    autoSubmitted: false,
    timeSpentSeconds: 725,
    submittedAt: "2026-12-12T06:30:00.000Z",
    ...over,
  };
}

const stats = {
  count: 30,
  passed: 15,
  minScore: 0,
  maxScore: 10,
  avgScore: 5,
  minPercent: 0,
  maxPercent: 100,
  avgPercent: 50,
  avgTimeSeconds: 600,
};

function item(over: Partial<ItemAnalysisItem> = {}): ItemAnalysisItem {
  return {
    questionId: "q",
    text: "Savol",
    responses: 30,
    correct: 15,
    unanswered: 0,
    difficulty: 0.5,
    discrimination: 0.5,
    upperCount: 8,
    lowerCount: 8,
    avgTimeSeconds: 40,
    correctOptionId: "b",
    options: [
      { id: "a", label: "A", text: "1", count: 5, upper: 0, lower: 3 },
      { id: "b", label: "B", text: "2", count: 15, upper: 8, lower: 2 },
      { id: "c", label: "C", text: "3", count: 5, upper: 0, lower: 2 },
      { id: "d", label: "D", text: "4", count: 5, upper: 0, lower: 1 },
    ],
    ...over,
  };
}

describe("natijalar: URL parametrlari", () => {
  it("noto'g'ri qiymatlar standartga tushadi (sahifa yiqilmaydi)", () => {
    const p = resultsParamsSchema.parse({
      q: "  Ali ",
      exam: "nope",
      class: CLASS,
      status: "hacked",
      sort: "drop table",
      dir: "up",
      page: "-3",
      size: "7",
    });
    expect(p).toEqual({
      q: "Ali",
      exam: undefined,
      class: CLASS,
      status: undefined,
      sort: undefined,
      dir: undefined,
      page: undefined,
      size: undefined,
    });
    expect(filtersFromParams(p)).toEqual({
      q: "Ali",
      examId: undefined,
      classId: CLASS,
      status: undefined,
      sort: undefined,
      dir: undefined,
    });
  });

  it("URL'ga faqat kerakli qiymatlar qaytadi", () => {
    const q = paramsToQuery(
      resultsParamsSchema.parse({ status: "all", size: "20", sort: "percent", dir: "asc" }),
    );
    expect(q).toEqual({
      q: undefined,
      exam: undefined,
      class: undefined,
      status: undefined,
      sort: "percent",
      dir: "asc",
      size: undefined,
    });
    expect(paramsToQuery(resultsParamsSchema.parse({ size: "50", status: "passed" })).size).toBe(
      "50",
    );
  });

  it("saralash havolasi: o'sha ustun — yo'nalish almashadi, boshqasi — standart; sahifa 1 ga qaytadi", () => {
    const base = { exam: EXAM, q: "ali", size: undefined };
    expect(sortHref(base, "percent", { sort: "submitted", dir: "desc" })).toBe(
      `/teacher/results?exam=${EXAM}&q=ali&sort=percent&dir=desc`,
    );
    expect(sortHref(base, "percent", { sort: "percent", dir: "desc" })).toContain("dir=asc");
    expect(sortHref(base, "student", { sort: "percent", dir: "desc" })).toContain(
      "sort=student&dir=asc",
    );
    expect(sortHref({ page: "3" }, "score", { sort: "score", dir: "asc" })).not.toContain("page=");
  });

  it("filtrlar matni (PDF sarlavhasi uchun)", () => {
    const text = describeFilters(
      { q: "Ali", examId: EXAM, classId: CLASS, status: "passed", sort: "percent", dir: "asc" },
      {
        exams: [{ id: EXAM, title: "Matematika", status: "active" }],
        classes: [{ id: CLASS, name: "9-A", academicYear: "2026-2027" }],
      },
    );
    expect(text).toEqual([
      'Qidirish: "Ali"',
      "Imtihon: Matematika",
      "Sinf: 9-A (2026-2027)",
      "Holat: O'tdi",
      "Foiz — o'sish tartibida",
    ]);
    expect(describeFilters({}, { exams: [], classes: [] })).toEqual([]);
  });
});

describe("item analysis talqini", () => {
  it("diskriminatsiya darajalari (Ebel)", () => {
    expect(discriminationLevel(0.45)).toBe("excellent");
    expect(discriminationLevel(0.4)).toBe("excellent");
    expect(discriminationLevel(0.35)).toBe("good");
    expect(discriminationLevel(0.2)).toBe("fair");
    expect(discriminationLevel(0.1)).toBe("poor");
    expect(discriminationLevel(-0.1)).toBe("negative");
    expect(discriminationLevel(null)).toBeNull();
  });

  it("yaxshi savol: belgisiz", () => {
    const flags = itemFlags(item());
    expect(flags).toEqual([]);
    expect(needsAttention(flags)).toBe(false);
  });

  it("juda oson va juda qiyin savollar belgilanadi", () => {
    expect(itemFlags(item({ difficulty: 0.95 })).map((f) => f.kind)).toContain("very_easy");
    expect(itemFlags(item({ difficulty: 0.1 })).map((f) => f.kind)).toContain("very_hard");
    expect(itemFlags(item({ difficulty: 0.9 })).map((f) => f.kind)).not.toContain("very_easy");
    expect(needsAttention(itemFlags(item({ difficulty: 0.1 })))).toBe(true);
  });

  it("yomon va teskari diskriminatsiya", () => {
    expect(itemFlags(item({ discrimination: 0.1 })).map((f) => f.kind)).toEqual([
      "poor_discrimination",
    ]);
    expect(itemFlags(item({ discrimination: -0.2 })).map((f) => f.kind)).toEqual([
      "negative_discrimination",
    ]);
  });

  it("ishlamaydigan va teskari distraktorlar", () => {
    const it1 = item({
      options: [
        { id: "a", label: "A", text: "1", count: 1, upper: 0, lower: 1 },
        { id: "b", label: "B", text: "2", count: 20, upper: 8, lower: 3 },
        { id: "c", label: "C", text: "3", count: 9, upper: 3, lower: 1 },
        { id: "d", label: "D", text: "4", count: 0, upper: 0, lower: 0 },
      ],
    });
    expect(itemFlags(it1)).toEqual([
      { kind: "non_functional", labels: ["A", "D"] },
      { kind: "reversed_distractor", labels: ["C"] },
    ]);
  });

  it("javobsiz savol (0 javob) — belgisiz, bo'lish xatosi yo'q", () => {
    expect(itemFlags(item({ responses: 0, difficulty: 0, discrimination: null }))).toEqual([]);
    expect(sharePercent(3, 0)).toBe(0);
    expect(sharePercent(27, 30)).toBe(90);
    expect(formatIndex(0.6667)).toBe("0.67");
    expect(formatIndex(null)).toBe("—");
  });
});

describe("eksport: CSV / Excel / PDF", () => {
  it("formula-injection: =, +, -, @ bilan boshlangan matn ' bilan himoyalanadi, sonlar son bo'lib qoladi", () => {
    const r = exportRow(
      row(1, {
        lastName: '=HYPERLINK("http://yomon.uz","bos")',
        firstName: "+998",
        login: "@x",
        examTitle: "-1",
      }),
    );
    expect(r[1]).toBe('=HYPERLINK("http://yomon.uz","bos")'); // exportRow xom; himoya yozishda
    const csv = csvChunk(
      [row(1, { lastName: '=HYPERLINK("http://yomon.uz","bos")', firstName: "+998" })],
      true,
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain(`"'=HYPERLINK(""http://yomon.uz"",""bos"")"`);
    expect(csv).toContain(",'+998,");
    expect(csv).not.toMatch(/,=HYPERLINK/);
  });

  it("CSV: BOM va sarlavha faqat birinchi bo'lakda, qatorlar CRLF", () => {
    const first = csvChunk([row(1)], true);
    const next = csvChunk([row(2)], false);
    expect(first.split("\r\n")[0]).toBe("\uFEFF" + EXPORT_HEADER.join(","));
    expect(next.startsWith("\uFEFF")).toBe(false);
    expect(next.startsWith("2,")).toBe(true);
    expect(csvChunk([], false)).toBe("");
    expect(csvChunk([], true)).toBe("\uFEFF" + EXPORT_HEADER.join(",") + "\r\n");
  });

  it("Excel: qayta o'qilganda sarlavha, 30 qator, sonlar va himoyalangan matn", async () => {
    const rows = Array.from({ length: 30 }, (_, i) => row(i + 1));
    rows[4] = row(5, { lastName: "=1+1" });
    const bytes = await resultsXlsx(rows);
    const table = await readXlsx(bytes);
    expect(table[0]).toEqual([...EXPORT_HEADER]);
    expect(table).toHaveLength(31);
    expect(table[1]?.[0]).toBe("1");
    expect(table[1]?.[11]).toBe("60");
    expect(table[5]?.[1]).toBe("'=1+1");
    expect(table[1]?.[14]).toBe("O'tdi");
  });

  it("PDF: haqiqiy PDF, 120 qator — bir necha sahifa, kirill va oʻ belgilari yiqitmaydi", async () => {
    const rows = Array.from({ length: 120 }, (_, i) => row(i + 1));
    rows[0] = row(1, {
      lastName: "Тошматов",
      firstName: "Ғайрат",
      examTitle: "Oʻzbek tili — test",
    });
    const bytes = await resultsPdf(rows, {
      generatedAt: new Date("2026-12-12T06:00:00Z"),
      filters: ["Imtihon: Oʻzbek tili"],
      stats,
      total: 120,
      truncatedAt: null,
    });
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(3);
    expect(doc.getTitle()).toBe("Natijalar hisoboti");
  });

  it("PDF: bo'sh ro'yxat ham hujjat bo'ladi (1 sahifa)", async () => {
    const bytes = await resultsPdf([], {
      generatedAt: new Date(),
      filters: [],
      stats: {
        ...stats,
        count: 0,
        passed: 0,
        minScore: null,
        maxScore: null,
        avgScore: null,
        minPercent: null,
        maxPercent: null,
        avgPercent: null,
        avgTimeSeconds: null,
      },
      total: 0,
      truncatedAt: null,
    });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
  });
});
