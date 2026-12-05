"use client";

import {
  BookOpenCheck,
  ClipboardList,
  GraduationCap,
  Home,
  LayoutDashboard,
  Library,
  Menu,
  ScrollText,
  Settings,
  ShieldCheck,
  Trophy,
  UserRound,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { messages } from "@/lib/i18n";
import { isActive, type NavIcon, type NavItem } from "@/lib/navigation";
import { cn } from "@/lib/utils";

const ICONS: Record<NavIcon, LucideIcon> = {
  dashboard: LayoutDashboard,
  classes: Users,
  students: GraduationCap,
  banks: Library,
  exams: ClipboardList,
  results: Trophy,
  audit: ScrollText,
  settings: Settings,
  admin: ShieldCheck,
  home: Home,
  profile: UserRound,
};

function NavLinks({ items, onNavigate }: { items: NavItem[]; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <ul className="flex flex-col gap-1">
      {items.map((item) => {
        const Icon = ICONS[item.icon];
        const active = isActive(pathname, item);
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                active
                  ? "bg-sidebar-active text-sidebar-active-foreground shadow-sm"
                  : "text-sidebar-muted hover:bg-sidebar-active/60 hover:text-sidebar-foreground",
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden />
              {item.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function Brand() {
  return (
    <Link
      href="/"
      className="text-sidebar-foreground flex items-center gap-2 px-3 text-base font-semibold"
    >
      <span className="bg-sidebar-active flex size-8 items-center justify-center rounded-lg">
        <BookOpenCheck className="size-4" aria-hidden />
      </span>
      {messages.app.name}
    </Link>
  );
}

/** Desktop (≥ 1024px): doimiy chap sidebar. */
export function DesktopSidebar({ items, footer }: { items: NavItem[]; footer?: React.ReactNode }) {
  return (
    <aside className="border-sidebar-border bg-sidebar sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-6 border-r py-5 lg:flex">
      <Brand />
      <nav aria-label={messages.nav.menu} className="flex-1 overflow-y-auto px-3">
        <NavLinks items={items} />
      </nav>
      {footer ? <div className="px-3">{footer}</div> : null}
    </aside>
  );
}

/**
 * Mobil/planshet (< 1024px): yuqori paneldagi menyu tugmasi + chapdan chiquvchi drawer.
 * Esc, fon bosilishi yoki sahifa almashganda yopiladi; yopiq drawer `inert` (fokuslanmaydi).
 */
export function MobileNav({ items, footer }: { items: NavItem[]; footer?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  // Panel <body> ga portal orqali chiziladi: header'dagi backdrop-blur ichidagi `fixed`
  // elementlarni header'ga "qamab" qo'yadi (containing block), natijada menyu bosilmay qolardi.
  const [mounted, setMounted] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <div className="lg:hidden">
      <button
        type="button"
        className="text-foreground hover:bg-muted inline-flex size-10 items-center justify-center rounded-md"
        aria-label={messages.nav.openMenu}
        aria-expanded={open}
        aria-controls="mobile-nav"
        data-testid="mobile-menu-button"
        onClick={() => setOpen(true)}
      >
        <Menu className="size-5" aria-hidden />
      </button>

      {mounted
        ? createPortal(
            <>
              <div
                className={cn(
                  "fixed inset-0 z-40 bg-black/50 transition-opacity lg:hidden",
                  open ? "opacity-100" : "pointer-events-none opacity-0",
                )}
                aria-hidden
                onClick={() => setOpen(false)}
              />
              <aside
                id="mobile-nav"
                role="dialog"
                aria-modal="true"
                aria-label={messages.nav.menu}
                className={cn(
                  "bg-sidebar fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col gap-6 py-5 shadow-xl transition-transform duration-200 lg:hidden",
                  open ? "translate-x-0" : "-translate-x-full",
                )}
                inert={!open}
              >
                <div className="flex items-center justify-between pr-3">
                  <Brand />
                  <button
                    type="button"
                    className="text-sidebar-foreground hover:bg-sidebar-active inline-flex size-9 items-center justify-center rounded-md"
                    aria-label={messages.nav.closeMenu}
                    onClick={() => setOpen(false)}
                  >
                    <X className="size-5" aria-hidden />
                  </button>
                </div>
                <nav className="flex-1 overflow-y-auto px-3" data-testid="mobile-nav">
                  <NavLinks items={items} onNavigate={() => setOpen(false)} />
                </nav>
                {footer ? <div className="px-3">{footer}</div> : null}
              </aside>
            </>,
            document.body,
          )
        : null}
    </div>
  );
}
