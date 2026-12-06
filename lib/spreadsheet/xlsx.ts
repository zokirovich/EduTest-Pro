import JSZip from "jszip";

import { safeCell, type CellValue } from "./sanitize";

/**
 * Minimal, bog'liqliksiz (faqat JSZip) XLSX yozish va o'qish.
 * Katta kutubxonalar (SheetJS/ExcelJS) o'rniga: kichik bundle, ma'lum xavfsizlik zaifliklari yo'q,
 * va har bir katak formula-injection himoyasidan o'tadi (yozishda formula umuman yaratilmaydi).
 */

export type Sheet = {
  name: string;
  rows: readonly (readonly CellValue[])[];
  /** Ustun kengliklari (belgilarda). */
  widths?: readonly number[];
  /** Birinchi qator sarlavha: qalin shrift va muzlatilgan. */
  header?: boolean;
};

export class SpreadsheetError extends Error {
  constructor(
    public readonly reason: "INVALID_FILE" | "TOO_LARGE" | "NO_SHEET",
    message: string,
  ) {
    super(message);
    this.name = "SpreadsheetError";
  }
}

/* ------------------------------------------------------------------ */
/* Yordamchilar                                                        */
/* ------------------------------------------------------------------ */

// XML 1.0 da ruxsat etilmagan boshqaruv belgilari olib tashlanadi.
const INVALID_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

function xmlEscape(value: string): string {
  return value
    .replace(INVALID_XML, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function xmlUnescape(value: string): string {
  return value.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_m, ent: string) => {
    switch (ent) {
      case "amp":
        return "&";
      case "lt":
        return "<";
      case "gt":
        return ">";
      case "quot":
        return '"';
      case "apos":
        return "'";
      default: {
        const code = ent.startsWith("#x") ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
        return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : "";
      }
    }
  });
}

export function columnLetter(index: number): string {
  let n = index + 1;
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function columnIndex(ref: string): number {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? "A";
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function sheetNameSafe(name: string): string {
  const cleaned = name
    .replace(/[\\/?*[\]:]/g, " ")
    .trim()
    .slice(0, 31);
  return cleaned || "Sheet1";
}

/* ------------------------------------------------------------------ */
/* Yozish                                                              */
/* ------------------------------------------------------------------ */

function sheetXml(sheet: Sheet): string {
  const out: string[] = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
  ];
  if (sheet.header) {
    out.push(
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>',
    );
  }
  if (sheet.widths?.length) {
    out.push("<cols>");
    sheet.widths.forEach((w, i) => {
      out.push(
        `<col min="${i + 1}" max="${i + 1}" width="${Math.max(4, Math.min(80, w))}" customWidth="1"/>`,
      );
    });
    out.push("</cols>");
  }
  out.push("<sheetData>");
  sheet.rows.forEach((row, r) => {
    const style = sheet.header && r === 0 ? ' s="1"' : "";
    out.push(`<row r="${r + 1}">`);
    row.forEach((raw, c) => {
      const ref = `${columnLetter(c)}${r + 1}`;
      const value = safeCell(raw);
      if (value === "") return;
      if (typeof value === "number") {
        out.push(`<c r="${ref}"${style}><v>${value}</v></c>`);
      } else {
        // inlineStr: sharedStrings shart emas; formula hech qachon yozilmaydi (<f> yo'q).
        out.push(
          `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`,
        );
      }
    });
    out.push("</row>");
  });
  out.push("</sheetData></worksheet>");
  return out.join("");
}

const STYLES_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
  '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  "</styleSheet>";

/** Bir yoki bir nechta varaqli .xlsx fayl (Uint8Array). */
export async function writeXlsx(sheets: readonly Sheet[]): Promise<Uint8Array> {
  if (sheets.length === 0) throw new Error("Kamida bitta varaq kerak");
  const zip = new JSZip();
  const names = sheets.map((s) => sheetNameSafe(s.name));

  zip.file(
    "[Content_Types].xml",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      sheets
        .map(
          (_s, i) =>
            `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
        )
        .join("") +
      "</Types>",
  );
  zip.file(
    "_rels/.rels",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      "</Relationships>",
  );
  zip.file(
    "xl/workbook.xml",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
      names
        .map((n, i) => `<sheet name="${xmlEscape(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join("") +
      "</sheets></workbook>",
  );
  zip.file(
    "xl/_rels/workbook.xml.rels",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      sheets
        .map(
          (_s, i) =>
            `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
        )
        .join("") +
      `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      "</Relationships>",
  );
  zip.file("xl/styles.xml", STYLES_XML);
  sheets.forEach((s, i) => zip.file(`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)));

  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

/* ------------------------------------------------------------------ */
/* O'qish                                                              */
/* ------------------------------------------------------------------ */

/** Ochilgandan keyingi umumiy hajm chegarasi ("zip bomb" himoyasi). */
const MAX_UNCOMPRESSED = 20 * 1024 * 1024;

async function readEntry(zip: JSZip, path: string): Promise<string | null> {
  const file = zip.file(path);
  if (!file) return null;
  // JSZip ichki metama'lumoti: siqilmagan hajm (ochishdan OLDIN tekshiramiz).
  const size = (file as unknown as { _data?: { uncompressedSize?: number } })._data
    ?.uncompressedSize;
  if (typeof size === "number" && size > MAX_UNCOMPRESSED) {
    throw new SpreadsheetError("TOO_LARGE", "Fayl ichidagi ma'lumot juda katta");
  }
  const text = await file.async("string");
  if (text.length > MAX_UNCOMPRESSED)
    throw new SpreadsheetError("TOO_LARGE", "Fayl ichidagi ma'lumot juda katta");
  return text;
}

function textOf(xml: string): string {
  // <t>..</t> bo'laklari (rich text <r><t>..</t></r> ham) birlashtiriladi; fonetik <rPh> tashlanadi.
  const withoutPhonetic = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "");
  let out = "";
  for (const m of withoutPhonetic.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g)) {
    out += xmlUnescape(m[1] ?? "");
  }
  return out;
}

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  return m ? xmlUnescape(m[1]!) : null;
}

/** Birinchi varaqni qatorlar (matn) ko'rinishida qaytaradi. Bo'sh kataklar — "". */
export async function readXlsx(data: ArrayBuffer | Uint8Array): Promise<string[][]> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(data);
  } catch {
    throw new SpreadsheetError("INVALID_FILE", "Fayl Excel (.xlsx) formatida emas yoki buzilgan");
  }

  const workbook = await readEntry(zip, "xl/workbook.xml");
  if (!workbook) throw new SpreadsheetError("INVALID_FILE", "Fayl Excel (.xlsx) formatida emas");

  // Birinchi varaqning fayl yo'li (workbook.xml.rels orqali)
  const firstSheetTag = /<sheet\b[^>]*>/.exec(workbook)?.[0];
  if (!firstSheetTag) throw new SpreadsheetError("NO_SHEET", "Faylda varaq topilmadi");
  const relId = attr(firstSheetTag, "r:id");
  let sheetPath = "xl/worksheets/sheet1.xml";
  const rels = await readEntry(zip, "xl/_rels/workbook.xml.rels");
  if (rels && relId) {
    for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
      if (attr(m[0], "Id") === relId) {
        const target = attr(m[0], "Target") ?? "";
        sheetPath = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
      }
    }
  }

  const sheet = await readEntry(zip, sheetPath);
  if (!sheet) throw new SpreadsheetError("NO_SHEET", "Faylda varaq topilmadi");

  const sharedXml = await readEntry(zip, "xl/sharedStrings.xml");
  const shared: string[] = [];
  if (sharedXml) {
    for (const m of sharedXml.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g))
      shared.push(textOf(m[1] ?? ""));
  }

  const rows: string[][] = [];
  // Bo'sh qator <row r="5"/> ko'rinishida ham kelishi mumkin — keyingi qatorni "yutib" yubormasin.
  for (const rm of sheet.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const rowAttrs = rm[1] ?? "";
    const rAttr = attr(`<row ${rowAttrs}>`, "r");
    const rowIndex = rAttr ? Number(rAttr) - 1 : rows.length;
    const cells: string[] = [];
    for (const cm of (rm[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const tag = `<c ${cm[1]}>`;
      const body = cm[2] ?? "";
      const ref = attr(tag, "r");
      const col = ref ? columnIndex(ref) : cells.length;
      const type = attr(tag, "t");
      let value = "";
      if (type === "inlineStr") {
        value = textOf(/<is\b[^>]*>([\s\S]*?)<\/is>/.exec(body)?.[1] ?? "");
      } else {
        const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1];
        if (v !== undefined) {
          const raw = xmlUnescape(v);
          if (type === "s") value = shared[Number(raw)] ?? "";
          else if (type === "b") value = raw === "1" ? "TRUE" : "FALSE";
          else if (type === "e") value = "";
          else value = raw;
        }
      }
      while (cells.length < col) cells.push("");
      cells[col] = value;
    }
    if (rowIndex >= 0 && rowIndex < 100_000) {
      while (rows.length < rowIndex) rows.push([]);
      rows[rowIndex] = cells;
    }
  }
  return rows;
}
