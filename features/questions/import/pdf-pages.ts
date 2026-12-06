import { PDFDocument } from "pdf-lib";

/** OCR uchun eng ko'p sahifa: har sahifa ~3–5 s, Vercel funksiyasi 60 s ichida tugashi kerak. */
export const MAX_OCR_PAGES = 10;

/** Ko'p sahifali PDF'ni bitta sahifali PDF'larga ajratadi (har biri alohida OCR qilinadi — progress uchun). */
export async function splitPdfPages(
  bytes: Uint8Array,
  maxPages = MAX_OCR_PAGES,
): Promise<Uint8Array[]> {
  const src = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const total = src.getPageCount();
  if (total > maxPages)
    throw new Error(`OCR uchun ko'pi bilan ${maxPages} sahifa (faylda ${total} ta)`);
  const out: Uint8Array[] = [];
  for (let i = 0; i < total; i++) {
    const one = await PDFDocument.create();
    const [page] = await one.copyPages(src, [i]);
    one.addPage(page);
    out.push(await one.save());
  }
  return out;
}
