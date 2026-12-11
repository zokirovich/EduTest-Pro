/**
 * Klaviatura: 1–4 yoki A–D — joriy savolda variant tanlash, ←/→ — oldingi/keyingi savol.
 * Matn maydonida yozilayotganda, modal ochiq bo'lsa yoki Ctrl/Alt/Meta bosilgan bo'lsa ishlamaydi.
 */
export type KeyAction = { type: "select"; index: number } | { type: "prev" } | { type: "next" };

export type KeyLike = {
  key: string;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  repeat?: boolean;
  targetTag?: string | null;
  targetEditable?: boolean;
};

const LETTERS = ["a", "b", "c", "d", "e", "f"];

export function keyToAction(e: KeyLike, optionCount: number): KeyAction | null {
  if (e.ctrlKey || e.altKey || e.metaKey) return null;
  const tag = (e.targetTag ?? "").toLowerCase();
  if (e.targetEditable || tag === "input" || tag === "textarea" || tag === "select") return null;

  if (e.key === "ArrowLeft") return { type: "prev" };
  if (e.key === "ArrowRight") return { type: "next" };
  if (e.repeat) return null;

  const k = e.key.toLowerCase();
  let index = -1;
  if (/^[1-9]$/.test(k)) index = Number(k) - 1;
  else if (k.length === 1) index = LETTERS.indexOf(k);
  if (index < 0 || index >= Math.min(optionCount, 4)) return null;
  return { type: "select", index };
}
