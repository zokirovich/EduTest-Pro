import { CheckCircle2, FileUp, FileQuestion, Pencil, Plus, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { QuestionsTable } from "@/features/questions/components/questions-table";
import { DIFFICULTIES } from "@/features/questions/import/types";
import { questionListParamsSchema } from "@/features/questions/schemas";
import {
  getBank,
  listQuestions,
  QUESTIONS_PAGE_SIZE,
  recentImportJobs,
} from "@/features/questions/server/queries";
import { requireUser } from "@/lib/auth/guard";
import { STAFF_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";
import { formatDateTime } from "@/lib/time";

export const metadata: Metadata = { title: messages.banks.questionsTitle };

const bm = messages.banks;
const qm = messages.questions;
const im = messages.importQuestions;

const SAVED: Record<string, string> = {
  created: bm.created,
  updated: bm.updated,
  question_created: qm.created,
  question_saved: qm.saved,
};

export default async function BankPage({
  params,
  searchParams,
}: {
  params: Promise<{ bankId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireUser(STAFF_ROLES);
  const { bankId } = await params;
  // RLS: boshqa o'qituvchining banki ko'rinmaydi → 404
  const bank = await getBank(bankId);
  if (!bank) notFound();

  const sp = await searchParams;
  const f = questionListParamsSchema.parse(sp);
  const page = f.page ?? 1;
  const [list, imports] = await Promise.all([
    listQuestions(bank.id, {
      q: f.q,
      type: f.type,
      difficulty: f.difficulty,
      topic: f.topic,
      page,
    }),
    recentImportJobs(bank.id),
  ]);
  const hasFilters = Boolean(f.q || f.type || f.difficulty || f.topic);
  const saved = typeof sp.saved === "string" ? SAVED[sp.saved] : undefined;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={bank.title}
        description={
          [bank.subject, bank.description].filter(Boolean).join(" · ") || bm.questionsTitle
        }
        testId="bank-title"
        actions={
          <>
            <Button asChild>
              <Link href={`/teacher/banks/${bank.id}/questions/new`} data-testid="question-new">
                <Plus aria-hidden />
                {bm.addQuestion}
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href={`/teacher/banks/${bank.id}/import`} data-testid="bank-import">
                <FileUp aria-hidden />
                {bm.importFile}
              </Link>
            </Button>
            <Button asChild variant="ghost">
              <Link href={`/teacher/banks/${bank.id}/edit`} data-testid="bank-edit">
                <Pencil aria-hidden />
                {messages.common.edit}
              </Link>
            </Button>
          </>
        }
      />

      {saved ? (
        <Alert variant="success" className="flex items-center gap-2" data-testid="bank-saved">
          <CheckCircle2 className="text-success size-4" aria-hidden />
          {saved}
        </Alert>
      ) : null}

      <form
        className="grid gap-2 sm:grid-cols-[1fr_auto_auto_auto_auto] sm:items-center"
        role="search"
        action={`/teacher/banks/${bank.id}`}
      >
        <label htmlFor="q-search" className="sr-only">
          {messages.common.search}
        </label>
        <Input
          id="q-search"
          name="q"
          defaultValue={f.q ?? ""}
          placeholder={qm.searchPlaceholder}
          maxLength={100}
        />
        <NativeSelect
          name="type"
          defaultValue={f.type ?? ""}
          aria-label={qm.type}
          className="sm:w-40"
        >
          <option value="">{qm.allTypes}</option>
          <option value="mcq">{qm.types.mcq}</option>
          <option value="true_false">{qm.types.true_false}</option>
        </NativeSelect>
        <NativeSelect
          name="difficulty"
          defaultValue={f.difficulty ?? ""}
          aria-label={qm.difficulty}
          className="sm:w-40"
        >
          <option value="">{qm.allDifficulties}</option>
          {DIFFICULTIES.map((d) => (
            <option key={d} value={d}>
              {qm.difficulties[d]}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          name="topic"
          defaultValue={f.topic ?? ""}
          aria-label={qm.topic}
          className="sm:w-44"
        >
          <option value="">{qm.allTopics}</option>
          {list.topics.map((tp) => (
            <option key={tp} value={tp}>
              {tp}
            </option>
          ))}
        </NativeSelect>
        <div className="flex gap-2">
          <Button type="submit" variant="outline" className="flex-1 sm:flex-none">
            <Search aria-hidden />
            {messages.common.filter}
          </Button>
          {hasFilters ? (
            <Button asChild variant="ghost">
              <Link href={`/teacher/banks/${bank.id}`}>{messages.common.reset}</Link>
            </Button>
          ) : null}
        </div>
      </form>

      {list.total === 0 ? (
        hasFilters ? (
          <EmptyState
            icon={Search}
            title={messages.common.noResults}
            description={messages.common.noResultsHint}
          />
        ) : (
          <EmptyState icon={FileQuestion} title={qm.empty} description={qm.emptyHint} />
        )
      ) : (
        <Card className="py-2">
          <CardContent className="px-2">
            <QuestionsTable bankId={bank.id} rows={list.rows} />
          </CardContent>
        </Card>
      )}

      <Pagination
        page={page}
        pageSize={QUESTIONS_PAGE_SIZE}
        total={list.total}
        basePath={`/teacher/banks/${bank.id}`}
        params={{ q: f.q, type: f.type, difficulty: f.difficulty, topic: f.topic }}
      />

      {imports.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{bm.recentImports}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col divide-y text-sm" data-testid="recent-imports">
              {imports.map((j) => (
                <li key={j.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <Link
                    href={`/teacher/banks/${bank.id}/import/${j.id}`}
                    className="font-medium hover:underline"
                  >
                    {j.fileName}
                  </Link>
                  <span className="text-muted-foreground flex items-center gap-2">
                    <Badge
                      variant={
                        j.phase === "completed"
                          ? "success"
                          : j.phase === "failed"
                            ? "danger"
                            : "default"
                      }
                    >
                      {im.phase[j.phase]}
                    </Badge>
                    {j.phase === "completed" ? `${j.imported} / ${j.total}` : null}
                    <span className="hidden sm:inline">{formatDateTime(j.createdAt)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
