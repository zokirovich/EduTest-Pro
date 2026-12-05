import { Building2, ScrollText } from "lucide-react";
import type { Metadata } from "next";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/guard";
import { ADMIN_ROLES, ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/time";

export const metadata: Metadata = { title: messages.admin.title };

const m = messages.admin;

export default async function AdminPage() {
  const user = await requireUser(ADMIN_ROLES);
  const supabase = await createSupabaseServerClient();

  const [{ data: org }, { data: members }, { data: audit }] = await Promise.all([
    supabase
      .from("organizations")
      .select("name, slug, created_at")
      .eq("id", user.organizationId)
      .single(),
    supabase.from("organization_members").select("role").eq("organization_id", user.organizationId),
    supabase
      .from("audit_logs")
      .select("id, created_at, action, status, actor_role")
      .eq("organization_id", user.organizationId)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  const counts = ROLES.map((role) => ({
    role,
    count: members?.filter((x) => x.role === role).length ?? 0,
  }));

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold tracking-tight" data-testid="admin-title">
        {m.title}
      </h1>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Building2 className="text-primary size-4" aria-hidden />
            {m.organization}: {org?.name}
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-4">
          {counts.map(({ role, count }) => (
            <div key={role} className="rounded-lg border px-4 py-3">
              <p className="text-2xl font-semibold">{count}</p>
              <p className="text-muted-foreground text-xs">{messages.roles[role]}</p>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ScrollText className="text-primary size-4" aria-hidden />
            {m.recentAudit}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {!audit?.length ? (
            <p className="text-muted-foreground text-sm">{m.noAudit}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-muted-foreground border-b text-left">
                    <th className="py-2 pr-4 font-medium">{m.colTime}</th>
                    <th className="py-2 pr-4 font-medium">{m.colAction}</th>
                    <th className="py-2 font-medium">{m.colStatus}</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.map((a) => (
                    <tr key={a.id} className="border-b last:border-0">
                      <td className="py-2 pr-4 whitespace-nowrap">
                        {formatDateTime(a.created_at)}
                      </td>
                      <td className="py-2 pr-4 font-mono text-xs">{a.action}</td>
                      <td className="py-2">{a.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
