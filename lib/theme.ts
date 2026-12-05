/** Mavzu (light/dark) — cookie'da saqlanadi, shuning uchun server to'g'ri klass bilan render qiladi. */
export const THEME_COOKIE = "theme";
export const THEMES = ["light", "dark", "system"] as const;
export type Theme = (typeof THEMES)[number];

export function parseTheme(value: string | undefined | null): Theme {
  return (THEMES as readonly string[]).includes(value ?? "") ? (value as Theme) : "system";
}

/**
 * "system" rejimida bo'yashdan oldin (FOUC'siz) dark klassini qo'yadigan skript.
 * CSP nonce bilan render qilinadi; foydalanuvchi ma'lumotini o'z ichiga olmaydi.
 */
export const SYSTEM_THEME_SCRIPT =
  "try{if(window.matchMedia('(prefers-color-scheme: dark)').matches)document.documentElement.classList.add('dark')}catch(e){}";
