import { Building2, KeyRound, Palette, UserRound } from "lucide-react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";

import { PageHeader } from "@/components/page-header";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/guard";
import { STAFF_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { parseTheme, THEME_COOKIE } from "@/lib/theme";

export const metadata: Metadata = { title: messages.pages.settingsTitle };

const p = messages.pages;

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 border-b py-2.5 last:border-0 sm:flex-row sm:justify-between">
      <dt className="text-muted-foreground text-sm">{label}</dt>
      <dd className="text-sm font-medium break-all">{value}</dd>
    </div>
  );
}

export default async function SettingsPage() {
  const user = await requireUser(STAFF_ROLES);
  const supabase = await createSupabaseServerClient();
  const { data: org } = await supabase
    .from("organizations")
    .select("name, slug, timezone")
    .eq("id", user.organizationId)
    .single();
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={p.settingsTitle} description={p.settingsSubtitle} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <UserRound className="text-primary size-4" aria-hidden />
              {p.profileCard}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <dl>
              <Row label={p.fullName} value={user.fullName} />
              <Row label={p.login} value={<code className="font-mono">{user.login}</code>} />
              <Row label={p.email} value={user.email ?? "—"} />
              <Row label={p.role} value={messages.roles[user.role]} />
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Building2 className="text-primary size-4" aria-hidden />
              {p.orgCard}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <dl>
              <Row label={p.orgName} value={org?.name ?? "—"} />
              <Row label={p.orgCode} value={<code className="font-mono">{org?.slug}</code>} />
              <Row label={p.timezone} value={org?.timezone ?? "Asia/Tashkent"} />
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <KeyRound className="text-primary size-4" aria-hidden />
              {p.securityCard}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Button asChild variant="outline">
              <Link href="/change-password">
                <KeyRound aria-hidden />
                {messages.nav.changePassword}
              </Link>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Palette className="text-primary size-4" aria-hidden />
              {p.appearanceCard}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex items-center justify-between gap-4">
            <p className="text-muted-foreground text-sm">{p.appearanceHint}</p>
            <ThemeToggle initial={theme} className="border" />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
