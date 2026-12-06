"use client";

import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  RotateCcw,
  TriangleAlert,
  Upload,
} from "lucide-react";
import { useActionState, useRef, useState, useTransition } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { messages, t } from "@/lib/i18n";

import {
  commitImportAction,
  previewImportFormAction,
  type ImportPreviewState,
  type ImportResult,
} from "../actions";
import { IMPORT_MAX_ROWS } from "../import-rules";

const im = messages.importStudents;
const sm = messages.students;

/** base64 → yuklab olinadigan fayl (parollar faqat brauzer xotirasida, serverda saqlanmaydi). */
function downloadBase64(base64: string, fileName: string) {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(
    new Blob([bytes], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function Done({ result, onNew }: { result: ImportResult; onNew: () => void }) {
  return (
    <Card data-testid="import-done">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CheckCircle2 className="text-success size-5" aria-hidden />
          {t("importStudents.doneTitle", { count: result.created })}
        </CardTitle>
        <CardDescription>{im.doneText}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            onClick={() => downloadBase64(result.fileBase64, result.fileName)}
            data-testid="import-download"
          >
            <Download aria-hidden />
            {im.downloadCredentials}
          </Button>
          <Button type="button" variant="ghost" onClick={onNew}>
            <RotateCcw aria-hidden />
            {im.newImport}
          </Button>
        </div>
        <Table data-testid="import-credentials">
          <TableHeader>
            <TableRow>
              <TableHead>{sm.colName}</TableHead>
              <TableHead className="hidden sm:table-cell">{sm.colClass}</TableHead>
              <TableHead>{sm.colLogin}</TableHead>
              <TableHead>{im.colPassword}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {result.credentials.map((c) => (
              <TableRow key={c.login}>
                <TableCell className="whitespace-normal">{c.fullName}</TableCell>
                <TableCell className="hidden sm:table-cell">{c.className}</TableCell>
                <TableCell className="font-mono">{c.login}</TableCell>
                <TableCell className="font-mono select-all">{c.password}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function Wizard({ onNew }: { onNew: () => void }) {
  const [preview, previewAction, checking] = useActionState<ImportPreviewState, FormData>(
    previewImportFormAction,
    null,
  );
  const [saving, startSaving] = useTransition();
  const [commitError, setCommitError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  // Idempotentlik kaliti: shu tekshiruv natijasi uchun bitta; ikki marta bosilsa ham bitta import.
  const batchId = useRef<string>(crypto.randomUUID());

  if (result) return <Done result={result} onNew={onNew} />;

  const data = preview?.ok ? preview.data : null;
  const previewError = preview && !preview.ok ? preview.error : null;
  const validRows = data
    ? data.rows.filter((r) => data.valid.some((v) => v.rowNo === r.rowNo))
    : [];

  function commit() {
    if (!data || validRows.length === 0) return;
    setCommitError(null);
    startSaving(async () => {
      const res = await commitImportAction({ batchId: batchId.current, rows: validRows });
      if (res.ok) setResult(res.data);
      else {
        setCommitError(res.error.message);
        // Xatodan keyin qayta urinish yangi kalit bilan (eski partiya "failed" bo'lib qoldi).
        if (res.error.code !== "CONFLICT") batchId.current = crypto.randomUUID();
      }
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>{im.step1}</CardTitle>
          <CardDescription>{im.step1Hint}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <a
              href="/teacher/students/import/template?format=xlsx"
              download
              data-testid="template-xlsx"
            >
              <FileSpreadsheet aria-hidden />
              {im.templateXlsx}
            </a>
          </Button>
          <Button asChild variant="ghost">
            <a
              href="/teacher/students/import/template?format=csv"
              download
              data-testid="template-csv"
            >
              <Download aria-hidden />
              {im.templateCsv}
            </a>
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{im.step2}</CardTitle>
          <CardDescription>
            {t("importStudents.step2Hint", { max: IMPORT_MAX_ROWS })}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            action={(fd) => {
              batchId.current = crypto.randomUUID();
              setCommitError(null);
              previewAction(fd);
            }}
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
          >
            <div className="flex flex-1 flex-col gap-1.5">
              <Label htmlFor="import-file">{im.file}</Label>
              <Input
                id="import-file"
                name="file"
                type="file"
                accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                required
                data-testid="import-file"
              />
            </div>
            <Button type="submit" disabled={checking} data-testid="import-check">
              {checking ? <Loader2 className="animate-spin" aria-hidden /> : <Upload aria-hidden />}
              {checking ? im.checking : im.check}
            </Button>
          </form>
          {previewError ? (
            <Alert variant="destructive" className="mt-4" data-testid="import-file-error">
              {previewError.fieldErrors?.file?.[0] ?? previewError.message}
            </Alert>
          ) : null}
        </CardContent>
      </Card>

      {data ? (
        <Card data-testid="import-preview">
          <CardHeader>
            <CardTitle>{im.previewTitle}</CardTitle>
            <CardDescription className="flex flex-wrap items-center gap-2">
              <span>{data.fileName}</span>
              <Badge variant="success" data-testid="import-valid-count">
                {data.valid.length}
              </Badge>
              <Badge
                variant={data.issues.length ? "danger" : "default"}
                data-testid="import-error-count"
              >
                {new Set(data.issues.map((i) => i.rowNo)).size}
              </Badge>
              <span>
                {t("importStudents.summary", {
                  valid: data.valid.length,
                  errors: new Set(data.issues.map((i) => i.rowNo)).size,
                })}
              </span>
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            {data.issues.length > 0 ? (
              <section className="flex flex-col gap-2" aria-labelledby="import-errors-title">
                <h3
                  id="import-errors-title"
                  className="text-destructive flex items-center gap-2 font-semibold"
                >
                  <TriangleAlert className="size-4" aria-hidden />
                  {im.errorsTitle}
                </h3>
                <Table data-testid="import-errors">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-16">{im.colRow}</TableHead>
                      <TableHead className="w-24">{im.colField}</TableHead>
                      <TableHead>{im.colError}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.issues.map((i, idx) => (
                      <TableRow key={`${i.rowNo}-${i.field}-${idx}`} data-testid="import-error-row">
                        <TableCell>{i.rowNo}</TableCell>
                        <TableCell>{im.fields[i.field]}</TableCell>
                        <TableCell className="text-destructive whitespace-normal">
                          {i.message}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </section>
            ) : null}

            {data.valid.length > 0 ? (
              <section className="flex flex-col gap-2" aria-labelledby="import-valid-title">
                <h3 id="import-valid-title" className="font-semibold">
                  {im.validTitle}
                </h3>
                <div className="max-h-96 overflow-y-auto rounded-lg border">
                  <Table data-testid="import-valid">
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-16">{im.colRow}</TableHead>
                        <TableHead>{sm.colName}</TableHead>
                        <TableHead>{sm.colLogin}</TableHead>
                        <TableHead>{sm.colClass}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.valid.map((v) => (
                        <TableRow key={v.rowNo}>
                          <TableCell>{v.rowNo}</TableCell>
                          <TableCell className="whitespace-normal">
                            {v.lastName} {v.firstName}
                          </TableCell>
                          <TableCell className="font-mono">{v.login}</TableCell>
                          <TableCell>{v.className}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </section>
            ) : (
              <Alert variant="warning">{im.noValid}</Alert>
            )}

            {commitError ? (
              <Alert variant="destructive" data-testid="import-commit-error">
                {commitError}
              </Alert>
            ) : null}

            {data.valid.length > 0 ? (
              <div>
                <Button
                  type="button"
                  size="lg"
                  onClick={commit}
                  disabled={saving}
                  data-testid="import-confirm"
                >
                  {saving ? (
                    <Loader2 className="animate-spin" aria-hidden />
                  ) : (
                    <CheckCircle2 aria-hidden />
                  )}
                  {saving
                    ? im.saving
                    : data.issues.length > 0
                      ? t("importStudents.confirmWithErrors", { count: data.valid.length })
                      : t("importStudents.confirm", { count: data.valid.length })}
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

export function ImportWizard() {
  const [round, setRound] = useState(0);
  return <Wizard key={round} onNew={() => setRound((r) => r + 1)} />;
}
