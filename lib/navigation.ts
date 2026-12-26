import { ADMIN_ROLES, type Role } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";

/** Sidebar bandlari. `icon` — lucide ikonka nomi (client komponentda xaritalanadi). */
export type NavIcon =
  | "dashboard"
  | "classes"
  | "students"
  | "banks"
  | "exams"
  | "results"
  | "audit"
  | "settings"
  | "admin"
  | "home"
  | "profile";

export type NavItem = { href: string; label: string; icon: NavIcon; exact?: boolean };

const n = messages.nav;

const STAFF_ITEMS: NavItem[] = [
  { href: "/teacher", label: n.dashboard, icon: "dashboard", exact: true },
  { href: "/teacher/classes", label: n.classes, icon: "classes" },
  { href: "/teacher/students", label: n.students, icon: "students" },
  { href: "/teacher/banks", label: n.banks, icon: "banks" },
  { href: "/teacher/exams", label: n.exams, icon: "exams" },
  { href: "/teacher/results", label: n.results, icon: "results" },
];

/**
 * Rolga mos menyu. Audit jurnali barcha xodimlarga (o'qituvchi faqat o'ziga tegishli yozuvlarni ko'radi —
 * public.teacher_audit_log), Boshqaruv faqat admin/owner uchun.
 */
export function navFor(role: Role): NavItem[] {
  if (role === "student") {
    return [
      { href: "/student", label: n.home, icon: "home", exact: true },
      { href: "/student/profile", label: n.profile, icon: "profile" },
    ];
  }
  const items = [...STAFF_ITEMS];
  const isAdmin = (ADMIN_ROLES as readonly Role[]).includes(role);
  items.push({ href: "/teacher/audit", label: n.audit, icon: "audit" });
  items.push({ href: "/teacher/settings", label: n.settings, icon: "settings" });
  if (isAdmin) items.push({ href: "/admin", label: n.admin, icon: "admin", exact: true });
  return items;
}

export function isActive(pathname: string, item: Pick<NavItem, "href" | "exact">): boolean {
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}
