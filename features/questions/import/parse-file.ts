import { parseCsv } from "@/lib/spreadsheet/csv";
import { readXlsx } from "@/lib/spreadsheet/xlsx";

import { extractDocxText } from "./docx-text";
import { decodeText, MAX_IMPORT_QUESTIONS, type FileKind } from "./file-check";
import { extractPdfText } from "./pdf-text";
import {
  autoMapColumns,
  mappingProblems,
  parseQuestionTable,
  type ColumnMapping,
} from "./table-parser";
import { parseQuestionsText } from "./text-parser";
import type { DraftQuestion } from "./types";

export type ParsedFile =
  | { mode: "text"; drafts: DraftQuestion[]; pages?: number }
  | {
      mode: "table";
      header: string[];
      /** Ustun ko'rinishi uchun birinchi 3 ta ma'lumot qatori. */
      sample: string[][];
      mapping: ColumnMapping;
      problems: string[];
      drafts: DraftQuestion[];
    }
  | { mode: "ocr_required"; pages: number };

export class TooManyQuestionsError extends Error {
  constructor(public readonly count: number) {
    super(`Faylda ${count} ta savol bor — bir importda ko'pi bilan ${MAX_IMPORT_QUESTIONS} ta`);
  }
}

function limit<T>(items: T[]): T[] {
  if (items.length > MAX_IMPORT_QUESTIONS) throw new TooManyQuestionsError(items.length);
  return items;
}

/**
 * Fayl turiga qarab savollarni ajratadi. Jadval fayllarida `mapping` berilmasa sarlavhadan
 * avtomatik topiladi; xarita to'liq bo'lmasa savollar bo'sh, `problems` to'ladi (UI xaritani so'raydi).
 */
export async function parseImportFile(
  kind: FileKind,
  bytes: Uint8Array,
  mapping?: ColumnMapping | null,
): Promise<ParsedFile> {
  if (kind === "csv" || kind === "xlsx") {
    const table = kind === "csv" ? parseCsv(decodeText(bytes)) : await readXlsx(bytes);
    const headerIndex = table.findIndex((r) => r.some((c) => c.trim() !== ""));
    const header = headerIndex >= 0 ? table[headerIndex]!.map((c) => c.trim()) : [];
    const used = mapping ?? autoMapColumns(header);
    const problems = header.length === 0 ? ["Fayl bo'sh"] : mappingProblems(used);
    const sample = table.slice(headerIndex + 1, headerIndex + 4).map((r) => [...r]);
    const drafts = problems.length === 0 ? limit(parseQuestionTable(table, used)) : [];
    return { mode: "table", header, sample, mapping: used, problems, drafts };
  }

  if (kind === "pdf") {
    const pdf = await extractPdfText(bytes);
    if (!pdf.hasTextLayer) return { mode: "ocr_required", pages: pdf.pages };
    return { mode: "text", drafts: limit(parseQuestionsText(pdf.text)), pages: pdf.pages };
  }

  const text = kind === "docx" ? await extractDocxText(bytes) : decodeText(bytes);
  return { mode: "text", drafts: limit(parseQuestionsText(text)) };
}

/**
 * OCR'ga xos xatolarni tuzatish (faqat OCR matni uchun — oddiy fayllarga tegmaydi):
 *  - variant harfi ikki marta o'qilgan: "Cc) 90", "Bb. 4" → "C) 90", "B. 4".
 */
export function cleanOcrText(text: string): string {
  return text.replace(/^(\s*)([A-E])([a-e])(?=\s*[).])/gm, (m, sp: string, a: string, b: string) =>
    a.toLowerCase() === b ? `${sp}${a}` : m,
  );
}

/** OCR natijasi (matn) → savollar. */
export function parseOcrText(text: string): DraftQuestion[] {
  return limit(parseQuestionsText(cleanOcrText(text)));
}
