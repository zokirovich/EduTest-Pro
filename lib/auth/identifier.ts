/**
 * Kirish identifikatorlari: email yoki (tashkilot kodi + login).
 * O'quvchilarning auth email'i ichki: `login@<tashkilot-kodi>.edutest.local` — foydalanuvchi uni ko'rmaydi.
 */

export const SYNTHETIC_EMAIL_DOMAIN = "edutest.local";

export const LOGIN_RE = /^[a-z0-9][a-z0-9._-]{2,31}$/;
export const ORG_SLUG_RE = /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type ParsedIdentifier =
  | { kind: "email"; email: string; throttleKey: string }
  | { kind: "login"; login: string; orgSlug: string; throttleKey: string };

export type IdentifierError = "ORG_REQUIRED" | "INVALID_LOGIN" | "INVALID_ORG" | "INVALID_EMAIL";

export function normalizeLogin(value: string): string {
  return value.trim().toLowerCase();
}

export function normalizeOrgSlug(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * Foydalanuvchi kiritgan "login yoki email" ni tahlil qiladi.
 * `@` bo'lsa — email; aks holda login va tashkilot kodi majburiy.
 */
export function parseIdentifier(
  rawIdentifier: string,
  rawOrgSlug?: string | null,
): ParsedIdentifier | { error: IdentifierError } {
  const identifier = rawIdentifier.trim();

  if (identifier.includes("@")) {
    const email = identifier.toLowerCase();
    if (!EMAIL_RE.test(email) || email.length > 254) return { error: "INVALID_EMAIL" };
    return { kind: "email", email, throttleKey: `id:${email}` };
  }

  const login = normalizeLogin(identifier);
  if (!LOGIN_RE.test(login)) return { error: "INVALID_LOGIN" };

  const orgSlug = normalizeOrgSlug(rawOrgSlug ?? "");
  if (!orgSlug) return { error: "ORG_REQUIRED" };
  if (!ORG_SLUG_RE.test(orgSlug)) return { error: "INVALID_ORG" };

  return { kind: "login", login, orgSlug, throttleKey: `id:${login}@${orgSlug}` };
}

/** O'quvchi uchun ichki auth email. */
export function syntheticEmail(login: string, orgSlug: string): string {
  return `${normalizeLogin(login)}@${normalizeOrgSlug(orgSlug)}.${SYNTHETIC_EMAIL_DOMAIN}`;
}

export function isSyntheticEmail(email: string | null | undefined): boolean {
  return Boolean(email && email.toLowerCase().endsWith(`.${SYNTHETIC_EMAIL_DOMAIN}`));
}

export function ipThrottleKey(ip: string | null): string {
  return `ip:${ip ?? "unknown"}`;
}

const TRANSLIT: Record<string, string> = {
  "o'": "o",
  "g'": "g",
  oʻ: "o",
  gʻ: "g",
  "o‘": "o",
  "g‘": "g",
  "o’": "o",
  "g’": "g",
  ш: "sh",
  ч: "ch",
  щ: "sh",
  ж: "j",
  ц: "ts",
  ю: "yu",
  я: "ya",
  ё: "yo",
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  е: "e",
  з: "z",
  и: "i",
  й: "y",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "x",
  ы: "i",
  э: "e",
  ў: "o",
  қ: "q",
  ғ: "g",
  ҳ: "h",
  ъ: "",
  ь: "",
};

/** Tashkilot nomidan kod (slug) taklifi: "Toshkent 5-maktab" → "toshkent-5-maktab". */
export function slugify(name: string): string {
  let s = name.toLowerCase().trim();
  for (const [from, to] of Object.entries(TRANSLIT)) s = s.split(from).join(to);
  s = s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/['`ʻ‘’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50)
    .replace(/-+$/g, "");
  return s.length >= 3 ? s : "";
}

/** Email'dan login taklifi: "Ali.Valiyev+1@mail.uz" → "ali.valiyev1". */
export function loginFromEmail(email: string): string {
  const local = email.split("@")[0] ?? "";
  let login = local.toLowerCase().replace(/[^a-z0-9._-]/g, "");
  login = login.replace(/^[._-]+/, "").slice(0, 32);
  return LOGIN_RE.test(login) ? login : "";
}
