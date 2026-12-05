import { KeyRound, UserRound } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getStudentDashboard } from "@/features/dashboard/server/queries";
import { requireUser } from "@/lib/auth/guard";
import { messages } from "@/lib/i18n";

export const metadata: Metadata = { title: messages.pages.studentProfileTitle };

const p = messages.pages;

export default async function StudentProfilePage() {
  const user = await requireUser(["student"]);
  const data = await getStudentDashboard();

  const rows: [string, string][] = [
    [p.fullName, user.fullName],
    [p.login, user.login],
    [messages.student.myClass, data.classes.join(", ") || "—"],
    [p.role, messages.roles[user.role]],
  ];

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <PageHeader title={p.studentProfileTitle} description={p.studentProfileSubtitle} />
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <UserRound className="text-primary size-4" aria-hidden />
            {p.profileCard}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <dl data-testid="student-profile">
            {rows.map(([k, v]) => (
              <div
                key={k}
                className="flex flex-col gap-0.5 border-b py-2.5 last:border-0 sm:flex-row sm:justify-between"
              >
                <dt className="text-muted-foreground text-sm">{k}</dt>
                <dd className="text-sm font-medium">{v}</dd>
              </div>
            ))}
          </dl>
          <Button asChild variant="outline" className="mt-4">
            <Link href="/change-password">
              <KeyRound aria-hidden />
              {messages.nav.changePassword}
            </Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
