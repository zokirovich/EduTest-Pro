import { CheckCircle2, Pencil, Plus, Search, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { classListParamsSchema } from "@/features/classes/schemas";
import { CLASSES_PAGE_SIZE, listClasses } from "@/features/classes/server/queries";
import { requireUser } from "@/lib/auth/guard";
import { ADMIN_ROLES, STAFF_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";

export const metadata: Metadata = { title: messages.classes.title };

const m = messages.classes;

const SAVED: Record<string, string> = {
  created: m.created,
  updated: m.updated,
  deleted: m.deleted,
};

export default async function ClassesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser(STAFF_ROLES);
  const isAdmin = (ADMIN_ROLES as readonly string[]).includes(user.role);
  const sp = await searchParams;
  const params = classListParamsSchema.parse(sp);
  const page = params.page ?? 1;
  const list = await listClasses({ q: params.q, page });
  const saved = typeof sp.saved === "string" ? SAVED[sp.saved] : undefined;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={m.title}
        description={isAdmin ? m.subtitleAdmin : m.subtitleTeacher}
        actions={
          isAdmin ? (
            <Button asChild>
              <Link href="/teacher/classes/new" data-testid="class-new">
                <Plus aria-hidden />
                {m.newClass}
              </Link>
            </Button>
          ) : null
        }
      />

      {saved ? (
        <Alert variant="success" className="flex items-center gap-2" data-testid="class-saved">
          <CheckCircle2 className="text-success size-4" aria-hidden />
          {saved}
        </Alert>
      ) : null}

      <form className="flex flex-wrap gap-2" role="search" action="/teacher/classes">
        <label htmlFor="class-q" className="sr-only">
          {messages.common.search}
        </label>
        <Input
          id="class-q"
          name="q"
          defaultValue={params.q ?? ""}
          placeholder={m.searchPlaceholder}
          className="max-w-xs"
          maxLength={100}
        />
        <Button type="submit" variant="outline">
          <Search aria-hidden />
          {messages.common.search}
        </Button>
        {params.q ? (
          <Button asChild variant="ghost">
            <Link href="/teacher/classes">{messages.common.reset}</Link>
          </Button>
        ) : null}
      </form>

      {list.total === 0 ? (
        params.q ? (
          <EmptyState
            icon={Search}
            title={messages.common.noResults}
            description={messages.common.noResultsHint}
          />
        ) : (
          <EmptyState
            icon={Users}
            title={m.empty}
            description={isAdmin ? m.emptyHintAdmin : m.emptyHintTeacher}
          />
        )
      ) : (
        <Card className="py-2">
          <CardContent className="px-2">
            <Table data-testid="classes-table">
              <TableHeader>
                <TableRow>
                  <TableHead>{m.colName}</TableHead>
                  <TableHead className="hidden sm:table-cell">{m.colYear}</TableHead>
                  <TableHead className="hidden md:table-cell">{m.colTeacher}</TableHead>
                  <TableHead>{m.colStudents}</TableHead>
                  {isAdmin ? <TableHead className="text-right">{m.colActions}</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.rows.map((c) => (
                  <TableRow key={c.id} data-testid="class-row">
                    <TableCell className="font-medium">
                      <Link
                        href={`/teacher/students?class=${c.id}`}
                        className="hover:underline"
                        title={m.viewStudents}
                      >
                        {c.name}
                      </Link>
                      {c.grade ? (
                        <span className="text-muted-foreground ml-2 text-xs">
                          {c.grade}-{m.colGrade.toLowerCase()}
                        </span>
                      ) : null}
                      <span className="text-muted-foreground block text-xs sm:hidden">
                        {c.academicYear}
                      </span>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">{c.academicYear}</TableCell>
                    <TableCell className="hidden md:table-cell">
                      {c.teacherName ?? <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell>
                      <Badge variant="primary">{c.students}</Badge>
                    </TableCell>
                    {isAdmin ? (
                      <TableCell className="text-right">
                        <Button asChild variant="ghost" size="sm">
                          <Link
                            href={`/teacher/classes/${c.id}`}
                            aria-label={`${messages.common.edit}: ${c.name}`}
                          >
                            <Pencil aria-hidden />
                            <span className="hidden sm:inline">{messages.common.edit}</span>
                          </Link>
                        </Button>
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <Pagination
        page={page}
        pageSize={CLASSES_PAGE_SIZE}
        total={list.total}
        basePath="/teacher/classes"
        params={{ q: params.q }}
      />
    </div>
  );
}
