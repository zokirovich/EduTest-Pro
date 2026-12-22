import { KeyRound, LogOut } from "lucide-react";
import { cookies } from "next/headers";
import Link from "next/link";

import { DesktopSidebar, MobileNav } from "@/components/layout/sidebar-nav";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { logoutAction } from "@/features/auth/actions";
import { NotificationBell } from "@/features/notifications/components/notification-bell";
import { myNotifications } from "@/features/notifications/server/queries";
import type { SessionUser } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";
import { navFor } from "@/lib/navigation";
import { parseTheme, THEME_COOKIE } from "@/lib/theme";

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

/** Kabinetlar qobig'i: sidebar (rolga mos), yuqori panel (mavzu, foydalanuvchi, chiqish) va kontent. */
export async function AppShell({
  user,
  children,
}: {
  user: SessionUser;
  children: React.ReactNode;
}) {
  const [cookieStore, notifications] = await Promise.all([cookies(), myNotifications()]);
  const theme = parseTheme(cookieStore.get(THEME_COOKIE)?.value);
  const items = navFor(user.role);
  const logout = (
    <form action={logoutAction}>
      <Button
        type="submit"
        variant="ghost"
        className="text-sidebar-muted hover:bg-sidebar-active/60 hover:text-sidebar-foreground w-full justify-start"
      >
        <LogOut aria-hidden />
        {messages.nav.logout}
      </Button>
    </form>
  );

  return (
    <div className="flex min-h-dvh">
      <DesktopSidebar items={items} footer={logout} />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="bg-card/90 supports-[backdrop-filter]:bg-card/75 sticky top-0 z-30 border-b backdrop-blur">
          <div className="flex h-14 items-center gap-2 px-4 sm:px-6">
            <MobileNav items={items} footer={logout} />
            <div className="ml-auto flex items-center gap-1 sm:gap-2">
              <NotificationBell items={notifications.items} unread={notifications.unread} />
              <ThemeToggle initial={theme} />
              <Button asChild variant="ghost" size="icon" title={messages.nav.changePassword}>
                <Link href="/change-password" aria-label={messages.nav.changePassword}>
                  <KeyRound aria-hidden />
                </Link>
              </Button>
              <div className="ml-1 flex items-center gap-2 border-l pl-3">
                <span
                  className="bg-secondary text-secondary-foreground hidden size-8 items-center justify-center rounded-full text-xs font-semibold sm:flex"
                  aria-hidden
                >
                  {initials(user.fullName)}
                </span>
                <div className="text-right text-sm leading-tight">
                  <p
                    className="max-w-[9rem] truncate font-medium sm:max-w-[14rem]"
                    data-testid="user-name"
                  >
                    {user.fullName}
                  </p>
                  <p className="text-muted-foreground text-xs" data-testid="user-role">
                    {messages.roles[user.role]}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </header>
        <main className="animate-fade-in mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
