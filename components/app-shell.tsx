import { GraduationCap, KeyRound, LogOut } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { logoutAction } from "@/features/auth/actions";
import { ADMIN_ROLES, STAFF_ROLES, type SessionUser } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";

/** Kabinetlar uchun umumiy qobiq: sarlavha, rolga mos menyu, foydalanuvchi va chiqish. */
export function AppShell({ user, children }: { user: SessionUser; children: React.ReactNode }) {
  const links: { href: string; label: string }[] = [];
  if ((STAFF_ROLES as readonly string[]).includes(user.role))
    links.push({ href: "/teacher", label: messages.nav.teacher });
  if ((ADMIN_ROLES as readonly string[]).includes(user.role))
    links.push({ href: "/admin", label: messages.nav.admin });
  if (user.role === "student") links.push({ href: "/student", label: messages.nav.student });

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="bg-card border-b">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-6 py-3">
          <Link href="/" className="flex items-center gap-2 font-semibold">
            <GraduationCap className="text-primary size-5" aria-hidden />
            {messages.app.name}
          </Link>
          <nav className="flex gap-4 text-sm" aria-label="Asosiy menyu">
            {links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                className="text-muted-foreground hover:text-foreground"
              >
                {l.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <div className="text-right text-sm leading-tight">
              <p className="font-medium" data-testid="user-name">
                {user.fullName}
              </p>
              <p className="text-muted-foreground text-xs" data-testid="user-role">
                {messages.roles[user.role]}
              </p>
            </div>
            <Button asChild variant="ghost" size="icon" title={messages.nav.changePassword}>
              <Link href="/change-password" aria-label={messages.nav.changePassword}>
                <KeyRound aria-hidden />
              </Link>
            </Button>
            <form action={logoutAction}>
              <Button type="submit" variant="outline" size="sm">
                <LogOut aria-hidden />
                {messages.nav.logout}
              </Button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-8">{children}</main>
    </div>
  );
}
