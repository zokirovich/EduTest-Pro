"use client";

import { Archive, Copy, Loader2, Pencil, Send, Trash2, Undo2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { ConfirmButton } from "@/components/confirm-button";
import { Button } from "@/components/ui/button";
import { messages } from "@/lib/i18n";
import { useHydrated } from "@/lib/use-hydrated";

import { copyExamAction, deleteExamAction, examStatusAction } from "../actions";
import type { ExamStatusValue } from "../schemas";

const em = messages.exams;

/** Holatga qarab ruxsat etilgan amallar. Bazada ham xuddi shu qoidalar (set_exam_status). */
export function ExamActions({
  examId,
  status,
  hasAttempts,
}: {
  examId: string;
  status: ExamStatusValue;
  hasAttempts: boolean;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [error, setError] = useState<string | null>(null);
  const [copying, startCopy] = useTransition();

  const changeStatus = (action: "publish" | "unpublish" | "archive", saved: string) => async () => {
    const res = await examStatusAction({ examId, action });
    if (!res.ok) return res.error.message;
    router.push(`/teacher/exams/${examId}?saved=${saved}`);
    router.refresh();
    return null;
  };

  return (
    <div
      className="flex flex-col gap-2"
      data-testid="exam-actions"
      data-ready={hydrated ? "true" : "false"}
    >
      <div className="flex flex-wrap items-start gap-2">
        {status === "draft" || status === "scheduled" || status === "active" ? (
          <Button asChild variant="outline">
            <Link href={`/teacher/exams/${examId}/edit`} data-testid="exam-edit">
              <Pencil aria-hidden />
              {messages.common.edit}
            </Link>
          </Button>
        ) : null}
        {status === "draft" ? (
          <ConfirmButton
            label={em.publish}
            confirmLabel={em.publishConfirm}
            icon={<Send aria-hidden />}
            variant="default"
            testId="exam-publish"
            onConfirm={changeStatus("publish", "published")}
          />
        ) : null}
        {status === "scheduled" && !hasAttempts ? (
          <ConfirmButton
            label={em.unpublish}
            confirmLabel={em.unpublish}
            icon={<Undo2 aria-hidden />}
            variant="outline"
            testId="exam-unpublish"
            onConfirm={changeStatus("unpublish", "unpublished")}
          />
        ) : null}
        {status === "draft" || status === "completed" ? (
          <ConfirmButton
            label={em.archive}
            confirmLabel={em.archiveConfirm}
            icon={<Archive aria-hidden />}
            variant="outline"
            testId="exam-archive"
            onConfirm={changeStatus("archive", "archived")}
          />
        ) : null}
        <Button
          type="button"
          variant="outline"
          disabled={copying || !hydrated}
          data-testid="exam-copy"
          onClick={() =>
            startCopy(async () => {
              setError(null);
              const res = await copyExamAction({ examId });
              if (!res.ok) {
                setError(res.error.message);
                return;
              }
              router.push(`/teacher/exams/${res.data.id}?saved=copied`);
              router.refresh();
            })
          }
        >
          {copying ? <Loader2 className="animate-spin" aria-hidden /> : <Copy aria-hidden />}
          {em.copy}
        </Button>
        {status === "draft" && !hasAttempts ? (
          <ConfirmButton
            label={messages.common.delete}
            icon={<Trash2 aria-hidden />}
            testId="exam-delete"
            onConfirm={async () => {
              const res = await deleteExamAction({ examId });
              if (!res.ok) return res.error.message;
              router.push("/teacher/exams?saved=deleted");
              router.refresh();
              return null;
            }}
          />
        ) : null}
      </div>
      {error ? (
        <p className="text-destructive text-sm" role="alert" data-testid="exam-actions-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
