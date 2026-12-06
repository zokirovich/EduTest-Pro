import { createHash } from "node:crypto";

import { normalizeForHash } from "./normalize";

/**
 * Savol matni hash'i (takroriy savollarni aniqlash uchun): sha256 hex.
 * Bazadagi private.question_text_hash() bilan bir xil natija beradi (SQL testida tekshirilgan).
 * Faqat serverda (node:crypto).
 */
export function questionTextHash(text: string): string {
  return createHash("sha256").update(normalizeForHash(text), "utf8").digest("hex");
}
