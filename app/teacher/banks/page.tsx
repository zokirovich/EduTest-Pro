import { Library } from "lucide-react";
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
import { STAFF_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/time";

export const metadata: Metadata = { title: messages.pages.banksTitle };

const p = messages.pages;

export default async function BanksPage() {
  await requireUser(STAFF_ROLES);
  const supabase = await createSupabaseServerClient();

  // RLS: o'qituvchi — o'z banklari; admin/owner — tashkilotdagi barcha banklar.
  const { data: banks, error } = await supabase
    .from("question_banks")
    .select("id, title, updated_at, subjects(name), questions(count)")
    .is("deleted_at", null)
    .order("updated_at", { ascending: false });
  if (error) throw new Error(`question_banks: ${error.code}`);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={p.banksTitle} description={p.banksSubtitle} />
      {!banks?.length ? (
        <EmptyState icon={Library} title={p.noBanksTitle} description={p.noBanksHint} />
      ) : (
        <Card className="py-2">
          <CardContent className="px-2">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{p.colTitle}</TableHead>
                  <TableHead>{p.colSubject}</TableHead>
                  <TableHead>{p.colQuestions}</TableHead>
                  <TableHead>{p.colUpdated}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {banks.map((b) => (
                  <TableRow key={b.id}>
                    <TableCell className="font-medium">{b.title}</TableCell>
                    <TableCell>{b.subjects?.name ?? "—"}</TableCell>
                    <TableCell>
                      <Badge variant="primary">{b.questions[0]?.count ?? 0}</Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground whitespace-nowrap">
                      {formatDate(b.updated_at)}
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
