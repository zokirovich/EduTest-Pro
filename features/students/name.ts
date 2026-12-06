/**
 * Ism va familiya qoidalari: istalgan alifbodagi harflar (o'zbek lotin/kirill, rus),
 * bo'sh joy, apostrof turlari (' ’ ʻ ʼ `), chiziqcha va nuqta. Harf bilan boshlanadi.
 * Raqam va `= + @` kabi belgilar taqiqlanadi — bu formula-injection xavfini ham kamaytiradi.
 */
export const NAME_RE = /^[\p{L}\p{M}][\p{L}\p{M}'’ʻʼ‘`. -]{0,99}$/u;

/** Bosh/oxirgi bo'sh joylar olib tashlanadi, ichkaridagi ketma-ket bo'sh joylar bittaga qisqaradi. */
export function normalizeName(value: string): string {
  return value.normalize("NFC").trim().replace(/\s+/g, " ");
}
