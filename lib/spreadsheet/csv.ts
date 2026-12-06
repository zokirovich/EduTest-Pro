import { safeCell, type CellValue } from "./sanitize";

/**
 * RFC 4180 CSV o'qish.
 *  - UTF-8 BOM olib tashlanadi;
 *  - ajratgich avtomatik: `;` (Excel'ning ko'p mintaqaviy sozlamalari) yoki `,`;
 *  - qo'shtirnoq ichidagi ajratgich, qator o'tishi va "" (qochirilgan qo'shtirnoq) qo'llab-quvvatlanadi.
 */
export function parseCsv(input: string): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const delimiter = detectDelimiter(text);

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let i = 0;

  while (i < text.length) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      field += ch;
      i++;
      continue;
    }
    if (ch === '"' && field === "") {
      inQuotes = true;
      i++;
      continue;
    }
    if (ch === delimiter) {
      row.push(field);
      field = "";
      i++;
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i += ch === "\r" && text[i + 1] === "\n" ? 2 : 1;
      continue;
    }
    field += ch;
    i++;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** Birinchi qatorda (qo'shtirnoqdan tashqarida) qaysi ajratgich ko'p bo'lsa — o'sha. */
function detectDelimiter(text: string): "," | ";" {
  let commas = 0;
  let semicolons = 0;
  let inQuotes = false;
  for (const ch of text) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && (ch === "\n" || ch === "\r")) break;
    else if (!inQuotes && ch === ",") commas++;
    else if (!inQuotes && ch === ";") semicolons++;
  }
  return semicolons > commas ? ";" : ",";
}

function quote(value: string | number): string {
  const s = String(value);
  return /[",;\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * CSV yozish: har bir katak formula-injection'dan himoyalangan, qatorlar CRLF bilan,
 * boshida UTF-8 BOM (Excel o'zbek harflarini — o', g', sh — to'g'ri ochishi uchun).
 */
export function toCsv(rows: readonly (readonly CellValue[])[]): string {
  return (
    "\uFEFF" + rows.map((r) => r.map((c) => quote(safeCell(c))).join(",")).join("\r\n") + "\r\n"
  );
}
