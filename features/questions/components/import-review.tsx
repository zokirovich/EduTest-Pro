"use client";

import {
  CheckCircle2,
  FileWarning,
  Loader2,
  Pencil,
  RotateCcw,
  ScanText,
  TriangleAlert,
  Undo2,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useHydrated } from "@/lib/use-hydrated";
import { messages, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import {
  cancelImportAction,
  commitImportAction,
  processImportAction,
  remapImportAction,
  startOcrAction,
  updateImportItemAction,
} from "../import-actions";
import { FIELD_LABELS, TABLE_FIELDS, type ColumnMapping } from "../import/table-parser";
import { OPTION_LETTERS } from "../import/types";
import type { ImportItem, ImportJob } from "../server/queries";
import { QuestionEditor, toEditorValue } from "./question-editor";

const im = messages.importQuestions;
const qm = messages.questions;
const PAGE = 50;
const BUSY_PHASES = new Set(["uploaded", "parsing", "ocr_processing", "committing"]);

type Filter = "all" | "error" | "warning" | "ok" | "excluded";

const SEVERITY_VARIANT = { ok: "success", warning: "warning", error: "danger" } as const;

function useAction() {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (
    fn: () => Promise<{ ok: boolean; error?: { message: string } }>,
    after?: () => void,
  ) => {
    setError(null);
    start(async () => {
      const res = await fn();
      if (!res.ok) setError(res.error?.message ?? messages.errors.INTERNAL);
      else after?.();
    });
  };
  return { pending, error, run };
}

function MappingEditor({ job }: { job: ImportJob }) {
  const router = useRouter();
  const header = job.meta.header ?? [];
  const [mapping, setMapping] = useState<ColumnMapping>(job.meta.mapping ?? ({} as ColumnMapping));
  const { pending, error, run } = useAction();

  return (
    <Card data-testid="mapping-editor">
      <CardHeader>
        <CardTitle>{im.mappingTitle}</CardTitle>
        <CardDescription>{im.mappingHint}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {job.meta.problems?.length ? (
          <Alert variant="warning" data-testid="mapping-problems">
            {job.meta.problems.join(". ")}
          </Alert>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {TABLE_FIELDS.map((f) => (
            <label key={f} className="flex flex-col gap-1 text-sm">
              <span className="font-medium">{FIELD_LABELS[f]}</span>
              <NativeSelect
                value={mapping[f] === null || mapping[f] === undefined ? "" : String(mapping[f])}
                onChange={(e) =>
                  setMapping({
                    ...mapping,
                    [f]: e.target.value === "" ? null : Number(e.target.value),
                  })
                }
                data-testid={`map-${f}`}
              >
                <option value="">{im.notUsed}</option>
                {header.map((h, i) => (
                  <option key={i} value={i}>
                    {t("importQuestions.column", { n: i + 1, name: h || "—" })}
                  </option>
                ))}
              </NativeSelect>
            </label>
          ))}
        </div>
        {job.meta.sample?.length ? (
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  {header.map((h, i) => (
                    <TableHead key={i}>
                      {i + 1}. {h}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {job.meta.sample.map((r, ri) => (
                  <TableRow key={ri}>
                    {header.map((_h, ci) => (
                      <TableCell key={ci} className="max-w-48 truncate">
                        {r[ci] ?? ""}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : null}
        {error ? <Alert variant="destructive">{error}</Alert> : null}
        <div>
          <Button
            type="button"
            disabled={pending}
            data-testid="mapping-apply"
            onClick={() =>
              run(
                () => remapImportAction({ jobId: job.id, mapping }),
                () => router.refresh(),
              )
            }
          >
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <RotateCcw aria-hidden />}
            {im.applyMapping}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function ItemCard({
  item,
  jobId,
  editable,
}: {
  item: ImportItem;
  jobId: string;
  editable: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const { pending, error, run } = useAction();
  const excluded = item.status === "skipped" && editable;
  const p = item.payload;

  return (
    <li
      className={cn(
        "rounded-lg border p-4",
        item.severity === "error" && !excluded && "border-destructive/50",
        excluded && "opacity-60",
      )}
      data-testid="import-item"
      data-severity={item.severity}
      data-status={item.status}
    >
      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold">{item.source}</span>
        <Badge variant={SEVERITY_VARIANT[item.severity]}>{im.severity[item.severity]}</Badge>
        {excluded ? <Badge>{im.excluded}</Badge> : null}
        {item.status === "imported" ? (
          <Badge variant="success">{messages.importQuestions.phase.completed}</Badge>
        ) : null}
        {item.status === "failed" && item.error ? (
          <Badge variant="danger">{item.error}</Badge>
        ) : null}
        <span className="text-muted-foreground">
          {qm.typesShort[p.type]} · {qm.difficulties[p.difficulty]} · {p.points} ball
          {p.topic ? ` · ${p.topic}` : ""}
        </span>
      </div>

      {editing ? (
        <QuestionEditor
          testId={`item-editor-${item.rowNo}`}
          initial={toEditorValue(p)}
          submitLabel={im.saveItem}
          onCancel={() => setEditing(false)}
          onSubmit={async (q) => {
            const res = await updateImportItemAction({
              action: "edit",
              jobId,
              itemId: item.id,
              question: q,
            });
            if (res.ok) {
              setEditing(false);
              router.refresh();
            }
            return res;
          }}
        />
      ) : (
        <>
          <p className="whitespace-pre-wrap" data-testid="item-text">
            {p.text || <span className="text-muted-foreground">—</span>}
          </p>
          {p.options.length > 0 ? (
            <ol className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
              {p.options.map((o, i) => (
                <li
                  key={i}
                  className={cn(
                    "rounded px-2 py-1",
                    p.correct === i ? "bg-success-soft text-success font-medium" : "bg-muted/50",
                  )}
                >
                  <span className="mr-1 font-semibold">{OPTION_LETTERS[i] ?? i + 1})</span>
                  {o}
                  {p.correct === i ? (
                    <CheckCircle2 className="ml-1 inline size-3.5" aria-label={qm.correct} />
                  ) : null}
                </li>
              ))}
            </ol>
          ) : null}
          {item.issues.length > 0 ? (
            <ul className="mt-2 flex flex-col gap-1 text-sm" data-testid="item-issues">
              {item.issues.map((iss, i) => (
                <li
                  key={i}
                  className={cn(
                    "flex items-start gap-1",
                    iss.level === "error" ? "text-destructive" : "text-warning",
                  )}
                >
                  {iss.level === "error" ? (
                    <XCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                  ) : (
                    <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                  )}
                  {iss.message}
                </li>
              ))}
            </ul>
          ) : null}
          {error ? <p className="text-destructive mt-2 text-sm">{error}</p> : null}
          {editable ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {!excluded ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setEditing(true)}
                  data-testid="item-edit"
                >
                  <Pencil aria-hidden />
                  {im.edit}
                </Button>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={pending}
                data-testid={excluded ? "item-include" : "item-exclude"}
                onClick={() =>
                  run(
                    () =>
                      updateImportItemAction({
                        action: excluded ? "include" : "exclude",
                        jobId,
                        itemId: item.id,
                      }),
                    () => router.refresh(),
                  )
                }
              >
                {pending ? (
                  <Loader2 className="animate-spin" aria-hidden />
                ) : excluded ? (
                  <Undo2 aria-hidden />
                ) : (
                  <XCircle aria-hidden />
                )}
                {excluded ? im.include : im.exclude}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </li>
  );
}

export function ImportReview({
  bankId,
  job,
  items,
  ocrAvailable,
}: {
  bankId: string;
  job: ImportJob;
  items: ImportItem[];
  ocrAvailable: boolean;
}) {
  const hydrated = useHydrated();
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(1);
  const commit = useAction();
  const other = useAction();
  const [done, setDone] = useState<{ imported: number; skipped: number } | null>(null);

  // Fon jarayonlari (tahlil, OCR) davomida sahifani avtomatik yangilab turamiz
  useEffect(() => {
    if (!BUSY_PHASES.has(job.phase)) return;
    const id = setInterval(() => router.refresh(), 2000);
    return () => clearInterval(id);
  }, [job.phase, router]);

  const editable = job.phase === "ready";
  const active = items.filter((i) => i.status === "pending");
  const counts = {
    ok: active.filter((i) => i.severity === "ok").length,
    warning: active.filter((i) => i.severity === "warning").length,
    error: active.filter((i) => i.severity === "error").length,
    excluded: items.filter((i) => i.status === "skipped").length,
  };
  const toCommit = counts.ok + counts.warning;
  const errors = items.filter(
    (i) => i.severity === "error" && (i.status === "pending" || !editable),
  );

  const filtered = useMemo(() => {
    switch (filter) {
      case "excluded":
        return items.filter((i) => i.status === "skipped");
      case "all":
        return items;
      default:
        return items.filter((i) => i.severity === filter && i.status !== "skipped");
    }
  }, [items, filter]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const shown = filtered.slice((page - 1) * PAGE, page * PAGE);

  return (
    <div
      className="flex flex-col gap-6"
      data-testid="import-review"
      data-phase={job.phase}
      data-ready={hydrated ? "true" : "false"}
    >
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">{job.fileName}</span>
        <Badge
          variant={
            job.phase === "failed" ? "danger" : job.phase === "completed" ? "success" : "primary"
          }
          data-testid="import-phase"
        >
          {im.phase[job.phase]}
        </Badge>
      </div>

      {other.error ? <Alert variant="destructive">{other.error}</Alert> : null}

      {BUSY_PHASES.has(job.phase) && job.phase !== "ocr_processing" ? (
        <Alert className="flex items-center gap-2">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          {im.parsing}
        </Alert>
      ) : null}

      {job.phase === "failed" ? (
        <Alert variant="destructive" className="flex flex-col gap-3" data-testid="import-failed">
          <p className="flex items-center gap-2 font-medium">
            <FileWarning className="size-4" aria-hidden />
            {job.error}
          </p>
          <div className="flex flex-wrap gap-2">
            {job.fileKind === "pdf" && job.meta.mode === "ocr_required" ? null : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={other.pending}
                onClick={() =>
                  other.run(
                    () => processImportAction({ jobId: job.id }),
                    () => router.refresh(),
                  )
                }
              >
                <RotateCcw aria-hidden />
                {im.retry}
              </Button>
            )}
            <Button asChild variant="ghost" size="sm">
              <Link href={`/teacher/banks/${bankId}/import`}>{im.newImport}</Link>
            </Button>
          </div>
        </Alert>
      ) : null}

      {job.phase === "ocr_required" ||
      (job.phase === "failed" && job.fileKind === "pdf" && job.meta.mode === "ocr_required") ? (
        <Card data-testid="ocr-required">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ScanText className="text-primary size-5" aria-hidden />
              {im.ocrTitle}
            </CardTitle>
            <CardDescription>
              {t("importQuestions.ocrText", { pages: job.meta.pages ?? 1 })}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {ocrAvailable ? (
              <div>
                <Button
                  type="button"
                  disabled={other.pending}
                  onClick={() =>
                    other.run(
                      () => startOcrAction({ jobId: job.id }),
                      () => router.refresh(),
                    )
                  }
                  data-testid="ocr-start"
                >
                  {other.pending ? (
                    <Loader2 className="animate-spin" aria-hidden />
                  ) : (
                    <ScanText aria-hidden />
                  )}
                  {im.ocrStart}
                </Button>
              </div>
            ) : (
              <Alert variant="warning" data-testid="ocr-not-configured">
                {im.ocrNotConfigured}
              </Alert>
            )}
          </CardContent>
        </Card>
      ) : null}

      {job.phase === "ocr_processing" ? (
        <Card data-testid="ocr-progress">
          <CardContent className="flex flex-col gap-2 pt-6">
            <p className="flex items-center gap-2 text-sm font-medium">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              {t("importQuestions.ocrProgress", { progress: job.ocrProgress ?? 0 })}
            </p>
            <div
              className="bg-muted h-2 w-full overflow-hidden rounded-full"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={job.ocrProgress ?? 0}
            >
              <div
                className="bg-primary h-full transition-[width]"
                style={{ width: `${job.ocrProgress ?? 0}%` }}
              />
            </div>
          </CardContent>
        </Card>
      ) : null}

      {job.phase === "completed" || done ? (
        <Alert variant="success" className="flex flex-col gap-3" data-testid="import-committed">
          <p className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="text-success size-4" aria-hidden />
            {t("importQuestions.committed", {
              imported: done?.imported ?? job.imported,
              skipped: done?.skipped ?? job.skipped,
            })}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm">
              <Link href={`/teacher/banks/${bankId}`}>{im.toBank}</Link>
            </Button>
            <Button asChild size="sm" variant="ghost">
              <Link href={`/teacher/banks/${bankId}/import`}>{im.newImport}</Link>
            </Button>
          </div>
        </Alert>
      ) : null}

      {job.phase === "ready" && job.meta.mode === "table" ? (
        <MappingEditor key={JSON.stringify(job.meta.mapping)} job={job} />
      ) : null}

      {(job.phase === "ready" || job.phase === "completed") && items.length > 0 ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle>{im.reviewTitle}</CardTitle>
              <CardDescription data-testid="import-summary">
                {t("importQuestions.summary", {
                  total: items.length,
                  ok: counts.ok,
                  warning: counts.warning,
                  error: counts.error,
                })}
              </CardDescription>
            </CardHeader>
            {editable ? (
              <CardContent className="flex flex-col gap-3">
                {commit.error ? <Alert variant="destructive">{commit.error}</Alert> : null}
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="lg"
                    disabled={commit.pending || toCommit === 0}
                    data-testid="import-commit"
                    onClick={() =>
                      commit.run(async () => {
                        const res = await commitImportAction({ jobId: job.id });
                        if (res.ok) {
                          setDone({ imported: res.data.imported, skipped: res.data.skipped });
                          router.refresh();
                        }
                        return res;
                      })
                    }
                  >
                    {commit.pending ? (
                      <Loader2 className="animate-spin" aria-hidden />
                    ) : (
                      <CheckCircle2 aria-hidden />
                    )}
                    {commit.pending
                      ? im.committing
                      : toCommit > 0
                        ? t("importQuestions.commit", { count: toCommit })
                        : im.nothingToCommit}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={other.pending}
                    onClick={() =>
                      other.run(
                        () => cancelImportAction({ jobId: job.id }),
                        () => router.push(`/teacher/banks/${bankId}`),
                      )
                    }
                    data-testid="import-cancel"
                  >
                    {im.cancel}
                  </Button>
                </div>
              </CardContent>
            ) : null}
          </Card>

          {errors.length > 0 ? (
            <section
              aria-labelledby="errors-panel-title"
              className="border-destructive/40 bg-destructive-soft/40 rounded-lg border p-4"
              data-testid="errors-panel"
            >
              <h2
                id="errors-panel-title"
                className="text-destructive mb-1 flex items-center gap-2 font-semibold"
              >
                <TriangleAlert className="size-4" aria-hidden />
                {im.errorsPanel} ({errors.length})
              </h2>
              <p className="text-muted-foreground mb-3 text-sm">{im.errorsHint}</p>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-28">{im.colQuestion}</TableHead>
                    <TableHead>{im.colReason}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {errors.map((e) => (
                    <TableRow key={e.id} data-testid="error-row">
                      <TableCell className="font-medium">{e.source}</TableCell>
                      <TableCell className="text-destructive whitespace-normal">
                        {e.issues
                          .filter((i) => i.level === "error")
                          .map((i) => i.message)
                          .join("; ")}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </section>
          ) : null}

          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filtr">
            {(
              [
                ["all", im.filterAll, items.length],
                ["error", im.filterError, counts.error],
                ["warning", im.filterWarning, counts.warning],
                ["ok", im.filterOk, counts.ok],
                ["excluded", im.filterExcluded, counts.excluded],
              ] as const
            ).map(([key, label, n]) => (
              <Button
                key={key}
                type="button"
                role="tab"
                aria-selected={filter === key}
                size="sm"
                variant={filter === key ? "default" : "outline"}
                onClick={() => {
                  setFilter(key);
                  setPage(1);
                }}
                data-testid={`filter-${key}`}
              >
                {label} ({n})
              </Button>
            ))}
          </div>

          <ol className="flex flex-col gap-3" data-testid="import-items">
            {shown.map((item) => (
              <ItemCard
                key={`${item.id}-${JSON.stringify(item.payload).length}-${item.status}`}
                item={item}
                jobId={job.id}
                editable={editable}
              />
            ))}
          </ol>

          {pages > 1 ? (
            <div className="flex items-center justify-between text-sm">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page === 1}
                onClick={() => setPage(page - 1)}
              >
                {messages.common.prev}
              </Button>
              <span className="text-muted-foreground">{t("common.pageOf", { page, pages })}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page === pages}
                onClick={() => setPage(page + 1)}
                data-testid="items-next"
              >
                {messages.common.next}
              </Button>
            </div>
          ) : null}
        </>
      ) : null}

      {job.phase === "ready" &&
      items.length === 0 &&
      !(job.meta.mode === "table" && job.meta.problems?.length) ? (
        <Alert variant="warning" data-testid="import-empty">
          {job.error ?? im.noQuestions}
        </Alert>
      ) : null}

      {job.phase === "cancelled" ? (
        <Alert>
          {im.phase.cancelled}.{" "}
          <Link className="underline" href={`/teacher/banks/${bankId}/import`}>
            {im.newImport}
          </Link>
        </Alert>
      ) : null}
    </div>
  );
}
