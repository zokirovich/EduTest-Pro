import { CheckCircle2, Library, Plus, Search } from "lucide-react";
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
import { bankListParamsSchema } from "@/features/questions/schemas";
import { BANKS_PAGE_SIZE, listBanks } from "@/features/questions/server/queries";
import { requireUser } from "@/lib/auth/guard";
import { STAFF_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";
import { formatDate } from "@/lib/time";

export const metadata: Metadata = { title: messages.banks.title };

const bm = messages.banks;

export default async function BanksPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireUser(STAFF_ROLES);
  const sp = await searchParams;
  const params = bankListParamsSchema.parse(sp);
  const page = params.page ?? 1;
  // RLS: o'qituvchi — o'z banklari; admin/owner — tashkilotdagi barcha banklar.
  const list = await listBanks({ q: params.q, page });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={bm.title}
        description={bm.subtitle}
        actions={
          <Button asChild>
            <Link href="/teacher/banks/new" data-testid="bank-new">
              <Plus aria-hidden />
              {bm.newBank}
            </Link>
          </Button>
        }
      />

      {sp.saved === "deleted" ? (
        <Alert variant="success" className="flex items-center gap-2">
          <CheckCircle2 className="text-success size-4" aria-hidden />
          {bm.deleted}
        </Alert>
      ) : null}

      <form className="flex flex-wrap gap-2" role="search" action="/teacher/banks">
        <label htmlFor="bank-q" className="sr-only">
          {messages.common.search}
        </label>
        <Input
          id="bank-q"
          name="q"
          defaultValue={params.q ?? ""}
          placeholder={bm.searchPlaceholder}
          className="max-w-xs"
          maxLength={100}
        />
        <Button type="submit" variant="outline">
          <Search aria-hidden />
          {messages.common.search}
        </Button>
        {params.q ? (
          <Button asChild variant="ghost">
            <Link href="/teacher/banks">{messages.common.reset}</Link>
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
          <EmptyState icon={Library} title={bm.empty} description={bm.emptyHint} />
        )
      ) : (
        <Card className="py-2">
          <CardContent className="px-2">
            <Table data-testid="banks-table">
              <TableHeader>
                <TableRow>
                  <TableHead>{bm.colTitle}</TableHead>
                  <TableHead className="hidden sm:table-cell">{bm.colSubject}</TableHead>
                  <TableHead>{bm.colQuestions}</TableHead>
                  <TableHead className="hidden md:table-cell">{bm.colOwner}</TableHead>
                  <TableHead className="hidden md:table-cell">{bm.colUpdated}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.rows.map((b) => (
                  <TableRow key={b.id} data-testid="bank-row">
                    <TableCell className="font-medium whitespace-normal">
                      <Link href={`/teacher/banks/${b.id}`} className="hover:underline">
                        {b.title}
                      </Link>
                      <span className="text-muted-foreground block text-xs font-normal sm:hidden">
                        {b.subject ?? ""}
                      </span>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">{b.subject ?? "—"}</TableCell>
                    <TableCell>
                      <Badge variant="primary">{b.questions}</Badge>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">{b.ownerName ?? "—"}</TableCell>
                    <TableCell className="text-muted-foreground hidden whitespace-nowrap md:table-cell">
                      {formatDate(b.updatedAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <Pagination
        page={page}
        pageSize={BANKS_PAGE_SIZE}
        total={list.total}
        basePath="/teacher/banks"
        params={{ q: params.q }}
      />
    </div>
  );
}
