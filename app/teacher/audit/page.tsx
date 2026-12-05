import { ScrollText } from "lucide-react";
import type { Metadata } from "next";

import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requireUser } from "@/lib/auth/guard";
import { ADMIN_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/time";

export const metadata: Metadata = { title: messages.pages.auditTitle };

const p = messages.pages;
const STATUS_VARIANT = { success: "success", denied: "warning", error: "danger" } as const;

export default async function AuditPage() {
  const user = await requireUser(ADMIN_ROLES);
  const supabase = await createSupabaseServerClient();

  const { data: logs, error } = await supabase
    .from("audit_logs")
    .select("id, created_at, action, status, actor_role, entity_type")
    .eq("organization_id", user.organizationId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw new Error(`audit_logs: ${error.code}`);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={p.auditTitle} description={p.auditSubtitle} />
      {!logs?.length ? (
        <EmptyState icon={ScrollText} title={p.noAuditTitle} />
      ) : (
        <Card className="py-2">
          <CardContent className="px-2">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{messages.admin.colTime}</TableHead>
                  <TableHead>{messages.admin.colAction}</TableHead>
                  <TableHead>{p.colActor}</TableHead>
                  <TableHead>{messages.admin.colStatus}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="text-muted-foreground whitespace-nowrap">
                      {formatDateTime(a.created_at)}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{a.action}</TableCell>
                    <TableCell>{a.actor_role ? messages.roles[a.actor_role] : "—"}</TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          STATUS_VARIANT[a.status as keyof typeof STATUS_VARIANT] ?? "default"
                        }
                      >
                        {a.status}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
