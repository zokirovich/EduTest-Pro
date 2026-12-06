"use client";

import { useRouter } from "next/navigation";

import { saveQuestionAction } from "../actions";
import type { QuestionPayload } from "../import/types";
import { QuestionEditor, toEditorValue } from "./question-editor";

/** Bankdagi savolni qo'lda yaratish / tahrirlash sahifasi uchun. */
export function QuestionForm({
  bankId,
  question,
  defaults,
}: {
  bankId: string;
  question?: (QuestionPayload & { id: string; inUse: boolean }) | null;
  defaults?: { subject?: string };
}) {
  const router = useRouter();
  return (
    <QuestionEditor
      initial={toEditorValue(question ?? null, { subject: defaults?.subject })}
      locked={question?.inUse ?? false}
      onCancel={() => router.push(`/teacher/banks/${bankId}`)}
      onSubmit={async (q) => {
        const res = await saveQuestionAction({
          bankId,
          questionId: question?.id ?? null,
          question: q,
        });
        if (res.ok) {
          router.push(
            `/teacher/banks/${bankId}?saved=${res.data.created ? "question_created" : "question_saved"}`,
          );
          router.refresh();
        }
        return res;
      }}
    />
  );
}
