import { uz, type Messages } from "@/messages/uz";

export const messages: Messages = uz;

/** "a.b.c" ko'rinishidagi barcha barg kalitlari (faqat string qiymatlar). */
type LeafPaths<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string
    ? `${P}${K}`
    : T[K] extends Record<string, unknown>
      ? LeafPaths<T[K], `${P}${K}.`>
      : never;
}[keyof T & string];

export type MessageKey = LeafPaths<Messages>;

/**
 * Tipga xavfsiz tarjima: `t("home.statusTitle")`.
 * `{nom}` ko'rinishidagi o'rinlarni params bilan almashtiradi.
 */
export function t(key: MessageKey, params?: Record<string, string | number>): string {
  let node: unknown = messages;
  for (const part of key.split(".")) {
    node = (node as Record<string, unknown>)[part];
  }
  if (typeof node !== "string") return key;
  if (!params) return node;
  return node.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}
