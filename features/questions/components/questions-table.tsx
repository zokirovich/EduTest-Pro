"use client";

import { CheckCircle2, Loader2, Pencil } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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

import { bulkQuestionsAction } from "../actions";
import { DIFFICULTIES, OPTION_LETTERS } from "../import/types";
import type { BULK_ACTIONS } from "../schemas";

const qm = messages.questions;

type Row = {
  id: string;
  type: "mcq" | "true_false";
  difficulty: "easy" | "medium" | "hard";
  text: string;
  topic: string | null;
  points: number;
  inUse: boolean;
  options: string[];
  correct: number | null;
};

const DIFF_VARIANT = { easy: "success", medium: "primary", hard: "danger" } as const;

/** Savollar jadvali: belgilash + ommaviy amallar (o'chirish, qiyinlik, ball, mavzu). */
export function QuestionsTable({ bankId, rows }: { bankId: string; rows: Row[] }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [action, setAction] = useState<(typeof BULK_ACTIONS)[number]>("difficulty");
  const [value, setValue] = useState("hard");
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  function apply(a: (typeof BULK_ACTIONS)[number], v?: string) {
    setResult(null);
    start(async () => {
      const res = await bulkQuestionsAction({ bankId, ids: [...selected], action: a, value: v });
      if (res.ok) {
        setResult({ ok: true, message: res.data.message });
        setSelected(new Set());
        setConfirmDelete(false);
        router.refresh();
      } else {
        setResult({ ok: false, message: res.error.fieldErrors?.value?.[0] ?? res.error.message });
      }
    });
  }

  return (
    <div
      className="flex flex-col gap-3"
      data-testid="questions-panel"
      data-ready={hydrated ? "true" : "false"}
    >
      {result ? (
        <Alert
          variant={result.ok ? "success" : "destructive"}
          className="flex items-center gap-2"
          data-testid="bulk-result"
        >
          {result.ok ? <CheckCircle2 className="text-success size-4" aria-hidden /> : null}
          {result.message}
        </Alert>
      ) : null}

      {selected.size > 0 ? (
        <div
          className="bg-muted/50 flex flex-wrap items-center gap-2 rounded-lg border p-3"
          role="toolbar"
          aria-label="Ommaviy amallar"
          data-testid="bulk-bar"
        >
          <span className="text-sm font-medium" data-testid="bulk-count">
            {t("questions.selected", { count: selected.size })}
          </span>
          <NativeSelect
            aria-label="Amal"
            className="w-auto"
            value={action}
            onChange={(e) => {
              const a = e.target.value as (typeof BULK_ACTIONS)[number];
              setAction(a);
              setValue(a === "difficulty" ? "hard" : a === "points" ? "1" : "");
              setConfirmDelete(false);
            }}
          >
            <option value="difficulty">{qm.bulkDifficulty}</option>
            <option value="points">{qm.bulkPoints}</option>
            <option value="topic">{qm.bulkTopic}</option>
            <option value="delete">{qm.bulkDelete}</option>
          </NativeSelect>
          {action === "difficulty" ? (
            <NativeSelect
              aria-label={qm.difficulty}
              className="w-auto"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            >
              {DIFFICULTIES.map((d) => (
                <option key={d} value={d}>
                  {qm.difficulties[d]}
                </option>
              ))}
            </NativeSelect>
          ) : action === "points" || action === "topic" ? (
            <Input
              aria-label={action === "points" ? qm.points : qm.topic}
              className="w-40"
              value={value}
              inputMode={action === "points" ? "decimal" : undefined}
              onChange={(e) => setValue(e.target.value)}
            />
          ) : null}
          {action === "delete" && !confirmDelete ? (
            <Button
              type="button"
              variant="outline"
              className="border-destructive/40 text-destructive"
              onClick={() => setConfirmDelete(true)}
              data-testid="bulk-delete"
            >
              {qm.bulkDelete}
            </Button>
          ) : action === "delete" ? (
            <Button
              type="button"
              variant="destructive"
              disabled={pending}
              onClick={() => apply("delete")}
              data-testid="bulk-delete-confirm"
            >
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
              {messages.common.confirmDelete}
            </Button>
          ) : (
            <Button
              type="button"
              disabled={pending}
              onClick={() => apply(action, value)}
              data-testid="bulk-apply"
            >
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
              {qm.bulkApply}
            </Button>
          )}
        </div>
      ) : null}

      <Table data-testid="questions-table">
        <TableHeader>
          <TableRow>
            <TableHead className="w-10">
              <input
                type="checkbox"
                aria-label={qm.selectAll}
                className="size-4"
                checked={allSelected}
                disabled={!hydrated}
                onChange={() =>
                  setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)))
                }
              />
            </TableHead>
            <TableHead>{qm.colText}</TableHead>
            <TableHead className="hidden md:table-cell">{qm.colType}</TableHead>
            <TableHead className="hidden sm:table-cell">{qm.colDifficulty}</TableHead>
            <TableHead className="hidden lg:table-cell">{qm.colTopic}</TableHead>
            <TableHead className="hidden sm:table-cell">{qm.colAnswer}</TableHead>
            <TableHead className="text-right">{qm.colPoints}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow
              key={r.id}
              data-testid="question-row"
              data-state={selected.has(r.id) ? "selected" : undefined}
            >
              <TableCell>
                <input
                  type="checkbox"
                  className="size-4"
                  aria-label={`Tanlash: ${r.text.slice(0, 60)}`}
                  checked={selected.has(r.id)}
                  disabled={!hydrated}
                  onChange={() => toggle(r.id)}
                />
              </TableCell>
              <TableCell className="max-w-md whitespace-normal">
                <Link
                  href={`/teacher/banks/${bankId}/questions/${r.id}`}
                  className="line-clamp-2 hover:underline"
                >
                  {r.text}
                </Link>
                <span className="text-muted-foreground mt-1 flex flex-wrap gap-1 text-xs">
                  {r.options.length} ta variant
                  {r.inUse ? <Badge variant="warning">{qm.inUseBadge}</Badge> : null}
                </span>
              </TableCell>
              <TableCell className="hidden md:table-cell">
                <Badge>{qm.typesShort[r.type]}</Badge>
              </TableCell>
              <TableCell className="hidden sm:table-cell">
                <Badge variant={DIFF_VARIANT[r.difficulty]}>{qm.difficulties[r.difficulty]}</Badge>
              </TableCell>
              <TableCell className="hidden lg:table-cell">{r.topic ?? "—"}</TableCell>
              <TableCell className="hidden font-semibold sm:table-cell">
                {r.correct !== null ? OPTION_LETTERS[r.correct] : "—"}
              </TableCell>
              <TableCell className="text-right">
                <span className="mr-2">{r.points}</span>
                <Button asChild variant="ghost" size="icon">
                  <Link
                    href={`/teacher/banks/${bankId}/questions/${r.id}`}
                    aria-label={`${messages.common.edit}: ${r.text.slice(0, 60)}`}
                  >
                    <Pencil aria-hidden />
                  </Link>
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
