import JSZip from "jszip";

/**
 * Yuklangan faylni tekshirish: kengaytma → e'lon qilingan MIME → hajm → haqiqiy mazmun (magic bytes).
 * Kengaytma yoki MIME'ni almashtirib yuborilgan fayl (masalan .exe → .docx) mazmun tekshiruvidan o'tmaydi.
 */
export {
  ALLOWED_MIME,
  checkDeclaredFile,
  CONTENT_TYPE,
  FILE_KINDS,
  kindFromName,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_QUESTIONS,
  type CheckResult,
  type FileKind,
} from "./file-types";
import { MAX_IMPORT_BYTES, type CheckResult, type FileKind } from "./file-types";

function startsWith(bytes: Uint8Array, sig: readonly number[]): boolean {
  return sig.every((b, i) => bytes[i] === b);
}

const ZIP_SIG = [0x50, 0x4b, 0x03, 0x04];
const PDF_SIG = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
const OLE_SIG = [0xd0, 0xcf, 0x11, 0xe0]; // eski .doc/.xls

/**
 * 2-bosqich (serverda, Storage'dan olingan HAQIQIY baytlar bo'yicha).
 * DOCX/XLSX — ZIP va ichida mos asosiy qism (word/document.xml yoki xl/workbook.xml) bo'lishi shart.
 */
export async function checkFileContent(
  kind: FileKind,
  bytes: Uint8Array,
): Promise<CheckResult<true>> {
  if (bytes.length === 0) return { ok: false, error: "Fayl bo'sh" };
  if (bytes.length > MAX_IMPORT_BYTES)
    return { ok: false, error: "Fayl hajmi 10 MB dan oshmasligi kerak" };

  if (kind === "pdf") {
    // Ba'zi PDF'larda %PDF- oldida bir necha bayt "axlat" bo'ladi (spec: birinchi 1024 bayt ichida)
    const head = bytes.subarray(0, 1024);
    for (let i = 0; i + PDF_SIG.length <= head.length; i++) {
      if (startsWith(head.subarray(i), PDF_SIG)) return { ok: true, value: true };
    }
    return { ok: false, error: "Fayl PDF emas (mazmuni .pdf kengaytmasiga mos kelmadi)" };
  }

  if (kind === "docx" || kind === "xlsx") {
    if (startsWith(bytes, OLE_SIG)) {
      return {
        ok: false,
        error: `Bu eski formatdagi fayl (.${kind === "docx" ? "doc" : "xls"}). Uni Word/Excel'da "${kind === "docx" ? ".docx" : ".xlsx"}" sifatida qayta saqlang`,
      };
    }
    if (!startsWith(bytes, ZIP_SIG))
      return { ok: false, error: `Fayl .${kind} formatida emas (mazmuni mos kelmadi)` };
    try {
      const zip = await JSZip.loadAsync(bytes);
      const main = kind === "docx" ? "word/document.xml" : "xl/workbook.xml";
      if (!zip.file(main)) return { ok: false, error: `Fayl .${kind} emas: ichida ${main} yo'q` };
    } catch {
      return { ok: false, error: "Fayl buzilgan (ZIP arxiv ochilmadi)" };
    }
    return { ok: true, value: true };
  }

  // txt / csv — matn bo'lishi shart: NUL bayt yo'q, kodirovka aniqlanadi
  if (
    startsWith(bytes, ZIP_SIG) ||
    startsWith(bytes, PDF_SIG) ||
    startsWith(bytes, OLE_SIG) ||
    startsWith(bytes, [0x4d, 0x5a])
  ) {
    return { ok: false, error: `Fayl matn (.${kind}) emas — ichida boshqa format` };
  }
  const isUtf16 = startsWith(bytes, [0xff, 0xfe]) || startsWith(bytes, [0xfe, 0xff]);
  if (!isUtf16 && bytes.subarray(0, 8192).includes(0)) {
    return { ok: false, error: `Fayl matn (.${kind}) emas — ikkilik (binary) ma'lumot bor` };
  }
  return { ok: true, value: true };
}

/**
 * Matn faylini o'qish: UTF-8 (BOM bilan/BOMsiz), UTF-16 (BOM bilan). UTF-8 bo'lmasa —
 * Windows-1251 (eski kirill fayllar) deb o'qiladi.
 */
export function decodeText(bytes: Uint8Array): string {
  if (startsWith(bytes, [0xef, 0xbb, 0xbf]))
    return new TextDecoder("utf-8").decode(bytes.subarray(3));
  if (startsWith(bytes, [0xff, 0xfe])) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (startsWith(bytes, [0xfe, 0xff])) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1251").decode(bytes);
  }
}
