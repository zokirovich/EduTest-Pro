import { ScrollText, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AUDIT_CATEGORIES,
  AUDIT_PAGE_SIZE,
  AUDIT_STATUSES,
  auditEntityHref,
  auditParamsSchema,
  auditParamsToQuery,
  hasAuditFilters,
  type AuditRow,
} from "@/features/audit/schemas";
import { listAuditLog } from "@/features/audit/server/queries";
import { requireUser } from "@/lib/auth/guard";
import { STAFF_ROLES } from "@/lib/auth/types";
import { messages, t } from "@/lib/i18n";
import { formatDateTime } from "@/lib/time";

export const metadata: Metadata = { title: messages.audit.title };

const am = messages.audit;
const STATUS_VARIANT = { success: "success", denied: "warning", error: "danger" } as const;

function ActorCell({ row }: { row: AuditRow }) {
  if (!row.actorId) return <span className="text-muted-foreground">{am.system}</span>;
  return (
    <div className="flex flex-col">
      <span className="font-medium">
        {row.actorName ?? row.actorLogin ?? "—"}
        {row.isMe ? (
          <Badge variant="primary" className="ml-2 align-middle">
            {am.me}
          </Badge>
        ) : null}
      </span>
      <span className="text-muted-foreground text-xs">
        {[row.actorLogin, row.actorRole ? messages.roles[row.actorRole] : null]
          .filter(Boolean)
          .join(" · ")}
      </span>
    </div>
  );
}

function EntityCell({ row }: { row: AuditRow }) {
  if (!row.entityType) return <span className="text-muted-foreground">—</span>;
  const label = am.entities[row.entityType] ?? row.entityType;
  const href = auditEntityHref(row.entityType, row.entityId);
  return href ? (
    <Link href={href} className="text-primary underline-offset-4 hover:underline">
      {label}
    </Link>
  ) : (
    <span>{label}</span>
  );
}

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireUser(STAFF_ROLES);
  const params = auditParamsSchema.parse(await searchParams);
  const page = params.page ?? 1;
  const list = await listAuditLog(params);
  const query = auditParamsToQuery(params);
  const filtered = hasAuditFilters(params);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={am.title}
        description={list.isAdmin ? am.subtitleAdmin : am.subtitleTeacher}
      />

      {/* key: URL o'zgarganda (masalan "Tozalash") forma qayta yaratiladi — eski qiymatlar qolmaydi */}
      <form
        key={JSON.stringify(query)}
        action="/teacher/audit"
        role="search"
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(12rem,1fr)_auto_auto_auto_auto_auto] lg:items-end"
        data-testid="audit-filters"
      >
        <div className="flex flex-col gap-1.5 sm:col-span-2 lg:col-span-1">
          <Label htmlFor="audit-q">{am.searchLabel}</Label>
          <Input
            id="audit-q"
            name="q"
            defaultValue={params.q ?? ""}
            placeholder={am.searchPlaceholder}
            maxLength={100}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="audit-category">{am.filterCategory}</Label>
          <NativeSelect
            id="audit-category"
            name="category"
            defaultValue={params.category ?? "all"}
            className="lg:w-48"
          >
            {AUDIT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {am.categories[c]}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="audit-status">{am.filterStatus}</Label>
          <NativeSelect
            id="audit-status"
            name="status"
            defaultValue={params.status ?? "all"}
            className="lg:w-40"
          >
            {AUDIT_STATUSES.map((st) => (
              <option key={st} value={st}>
                {am.statuses[st]}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="audit-from">{am.filterFrom}</Label>
          <Input id="audit-from" name="from" type="date" defaultValue={params.from ?? ""} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="audit-to">{am.filterTo}</Label>
          <Input id="audit-to" name="to" type="date" defaultValue={params.to ?? ""} />
        </div>
        <div className="flex gap-2">
          <Button
            type="submit"
            variant="outline"
            className="flex-1 sm:flex-none"
            data-testid="audit-apply"
          >
            <Search aria-hidden />
            {messages.common.filter}
          </Button>
          {filtered ? (
            <Button asChild variant="ghost">
              <Link href="/teacher/audit" data-testid="audit-reset">
                {messages.common.reset}
              </Link>
            </Button>
          ) : null}
        </div>
      </form>

      {list.total === 0 ? (
        <EmptyState
          icon={ScrollText}
          title={filtered ? am.empty : am.emptyNoData}
          description={filtered ? am.emptyHint : undefined}
        />
      ) : (
        <>
          <p className="text-muted-foreground text-sm" data-testid="audit-total">
            {t("audit.total", { n: list.total })}
          </p>
          <Card className="py-2">
            <CardContent className="px-2">
              <Table data-testid="audit-table">
                <TableHeader>
                  <TableRow>
                    <TableHead>{am.colTime}</TableHead>
                    <TableHead>{am.colActor}</TableHead>
                    <TableHead>{am.colAction}</TableHead>
                    <TableHead>{am.colEntity}</TableHead>
                    <TableHead>{am.colStatus}</TableHead>
                    {list.isAdmin ? <TableHead>{am.colIp}</TableHead> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.rows.map((row) => (
                    <TableRow
                      key={row.id}
                      data-testid="audit-row"
                      data-action={row.action}
                      data-status={row.status}
                    >
                      <TableCell className="text-muted-foreground whitespace-nowrap">
                        {formatDateTime(row.createdAt)}
                      </TableCell>
                      <TableCell>
                        <ActorCell row={row} />
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col">
                          <span>{am.actions[row.action] ?? row.action}</span>
                          <span className="text-muted-foreground font-mono text-xs">
                            {row.action}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <EntityCell row={row} />
                      </TableCell>
                      <TableCell>
                        <Badge variant={STATUS_VARIANT[row.status]}>
                          {am.statuses[row.status]}
                        </Badge>
                      </TableCell>
                      {list.isAdmin ? (
                        <TableCell className="text-muted-foreground font-mono text-xs">
                          {row.ip ?? "—"}
                        </TableCell>
                      ) : null}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          <Pagination
            page={page}
            pageSize={AUDIT_PAGE_SIZE}
            total={list.total}
            basePath="/teacher/audit"
            params={query}
          />
        </>
      )}
    </div>
  );
}
