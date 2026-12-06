/**
 * PDF → matn (pdfjs-dist, Node "legacy" build). Matn qatlami bo'lmasa (skanerlangan PDF) —
 * `hasTextLayer: false`: import "OCR kerak" holatiga o'tadi.
 */
export const MAX_PDF_PAGES = 200;

export type PdfText = { text: string; pages: number; hasTextLayer: boolean };

type TextItem = { str: string; hasEOL?: boolean; transform?: number[] };

export async function extractPdfText(bytes: Uint8Array): Promise<PdfText> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // Node'da alohida worker thread yo'q: pdfjs "asosiy oqim" worker'idan foydalanadi. Uni aniq import
  // qilamiz — aks holda pdfjs faylni dinamik qidiradi va Vercel funksiya paketida u bo'lmasligi mumkin.
  const g = globalThis as { pdfjsWorker?: unknown };
  g.pdfjsWorker ??= await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes), // pdfjs buferni "transfer" qiladi — nusxa beramiz
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  });
  const doc = await task.promise;

  try {
    const pages = Math.min(doc.numPages, MAX_PDF_PAGES);
    const out: string[] = [];
    let visibleChars = 0;
    for (let p = 1; p <= pages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      let line = "";
      let lastY: number | null = null;
      for (const raw of content.items as TextItem[]) {
        if (typeof raw.str !== "string") continue;
        const y = raw.transform?.[5] ?? null;
        // Yangi qator: pdfjs hasEOL belgisi yoki Y koordinatasi o'zgarganda
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 2 && line.trim()) {
          out.push(line);
          line = "";
        }
        line += raw.str;
        visibleChars += raw.str.replace(/\s/g, "").length;
        if (raw.hasEOL) {
          out.push(line);
          line = "";
        }
        if (y !== null) lastY = y;
      }
      if (line) out.push(line);
      out.push(""); // sahifa chegarasi
      page.cleanup();
    }
    // Sahifasiga o'rtacha 20 ta ko'rinadigan belgidan kam — matn qatlami yo'q (skaner)
    const hasTextLayer = visibleChars >= Math.max(20, pages * 20);
    return { text: out.join("\n"), pages: doc.numPages, hasTextLayer };
  } finally {
    // Yuklash vazifasini yopish hujjat va ishchi (worker) resurslarini ham bo'shatadi
    await task.destroy();
  }
}
