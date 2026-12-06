/**
 * Fayl turlari va e'lon qilingan ma'lumot (nom, hajm, MIME) bo'yicha tekshiruv.
 * Sof modul — brauzerda ham ishlatiladi (jszip kabi og'ir bog'liqliksiz).
 * Haqiqiy mazmun (magic bytes) tekshiruvi — file-check.ts (faqat serverda).
 */
export const FILE_KINDS = ["txt", "csv", "xlsx", "docx", "pdf"] as const;
export type FileKind = (typeof FILE_KINDS)[number];

export const MAX_IMPORT_BYTES = 10 * 1024 * 1024;
export const MAX_IMPORT_QUESTIONS = 1000;

const EXT: Record<string, FileKind> = {
  txt: "txt",
  csv: "csv",
  xlsx: "xlsx",
  docx: "docx",
  pdf: "pdf",
};

/** Brauzerlar har xil MIME yuboradi (Windows'da CSV — "application/vnd.ms-excel"). Bo'sh MIME ham qabul qilinadi. */
export const ALLOWED_MIME: Record<FileKind, readonly string[]> = {
  txt: ["text/plain", ""],
  csv: ["text/csv", "text/plain", "application/csv", "application/vnd.ms-excel", ""],
  xlsx: [
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/octet-stream",
    "",
  ],
  docx: [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/octet-stream",
    "",
  ],
  pdf: ["application/pdf", ""],
};

/** Storage'ga yuklashda ishlatiladigan aniq Content-Type. */
export const CONTENT_TYPE: Record<FileKind, string> = {
  txt: "text/plain",
  csv: "text/csv",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf: "application/pdf",
};

export type CheckResult<T> = { ok: true; value: T } | { ok: false; error: string };

export function kindFromName(name: string): FileKind | null {
  const ext = /\.([a-z0-9]+)$/i.exec(name.trim())?.[1]?.toLowerCase();
  return ext ? (EXT[ext] ?? null) : null;
}

/** 1-bosqich (yuklashdan OLDIN, mijoz e'lon qilgan ma'lumot bo'yicha). */
export function checkDeclaredFile(input: {
  name: string;
  size: number;
  mime: string;
}): CheckResult<FileKind> {
  const kind = kindFromName(input.name);
  if (!kind)
    return { ok: false, error: "Faqat .txt, .csv, .xlsx, .docx yoki .pdf fayl yuklash mumkin" };
  if (!ALLOWED_MIME[kind].includes(input.mime.toLowerCase())) {
    return { ok: false, error: `Fayl turi (${input.mime}) kengaytmasiga (.${kind}) mos emas` };
  }
  if (input.size <= 0) return { ok: false, error: "Fayl bo'sh" };
  if (input.size > MAX_IMPORT_BYTES)
    return { ok: false, error: "Fayl hajmi 10 MB dan oshmasligi kerak" };
  return { ok: true, value: kind };
}
