import { ADMIN_ROLES, STAFF_ROLES, type Role } from "./types";

/**
 * Marshrutlarga kirish qoidalari — middleware va server layoutlar bir xil qoidadan foydalanadi.
 * Bu fayl "sof": Edge (middleware), Node va testlarda ishlaydi.
 */

export const LOGIN_PATH = "/login";
export const REGISTER_PATH = "/register";
export const CHANGE_PASSWORD_PATH = "/change-password";

/** Owner — tashkilotni yaratgan o'qituvchi: asosiy ishi o'qituvchi hududida, admin hududiga ham kira oladi. */
export const ROLE_HOME: Record<Role, string> = {
  owner: "/teacher",
  admin: "/admin",
  teacher: "/teacher",
  student: "/student",
};

export const PROTECTED_AREAS: readonly { prefix: string; roles: readonly Role[] }[] = [
  { prefix: "/admin", roles: ADMIN_ROLES },
  { prefix: "/teacher", roles: STAFF_ROLES },
  { prefix: "/student", roles: ["student"] },
  // O'quvchi imtihon oynasi (chalg'ituvchi menyusiz alohida qobiq)
  { prefix: "/exam", roles: ["student"] },
];

const AUTH_PAGES = [LOGIN_PATH, REGISTER_PATH];

export type RouteSession = { role: Role; mustChangePassword: boolean } | null;
export type RouteDecision = { type: "allow" } | { type: "redirect"; to: string };

function matches(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function protectedAreaFor(pathname: string) {
  return PROTECTED_AREAS.find((a) => matches(pathname, a.prefix)) ?? null;
}

export function isAuthPage(pathname: string): boolean {
  return AUTH_PAGES.some((p) => matches(pathname, p));
}

export function homeFor(session: NonNullable<RouteSession>): string {
  return session.mustChangePassword ? CHANGE_PASSWORD_PATH : ROLE_HOME[session.role];
}

/** Ochiq redirect'dan himoya: faqat ichki, nisbiy yo'l. */
export function safeNextPath(next: string | null | undefined): string | null {
  if (!next || next.length > 512) return null;
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return null;
  for (let i = 0; i < next.length; i++) {
    if (next.charCodeAt(i) < 0x20) return null; // boshqaruv belgilari (header injection)
  }
  return next;
}

export function resolveRouteAccess(pathname: string, session: RouteSession): RouteDecision {
  const area = protectedAreaFor(pathname);
  const isChangePassword = matches(pathname, CHANGE_PASSWORD_PATH);

  if (area || isChangePassword) {
    if (!session) {
      const next = area ? `?next=${encodeURIComponent(pathname)}` : "";
      return { type: "redirect", to: `${LOGIN_PATH}${next}` };
    }
    if (session.mustChangePassword && !isChangePassword) {
      return { type: "redirect", to: CHANGE_PASSWORD_PATH };
    }
    if (area && !area.roles.includes(session.role)) {
      return { type: "redirect", to: ROLE_HOME[session.role] };
    }
    return { type: "allow" };
  }

  if (isAuthPage(pathname) && session) {
    return { type: "redirect", to: homeFor(session) };
  }

  return { type: "allow" };
}

/** Kirishdan keyin qayerga: majburiy parol almashtirish → ruxsat etilgan `next` → rol sahifasi. */
export function postLoginRedirect(
  session: NonNullable<RouteSession>,
  next?: string | null,
): string {
  if (session.mustChangePassword) return CHANGE_PASSWORD_PATH;
  const safe = safeNextPath(next);
  if (safe && !isAuthPage(safe.split("?")[0] ?? safe)) {
    const decision = resolveRouteAccess(safe.split("?")[0] ?? safe, session);
    if (decision.type === "allow") return safe;
  }
  return ROLE_HOME[session.role];
}
