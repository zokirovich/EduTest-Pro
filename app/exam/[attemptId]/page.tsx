import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";

import { AttemptFinished } from "@/features/exam-taking/components/attempt-finished";
import { ExamRoom } from "@/features/exam-taking/components/exam-room";
import { getAttemptReview } from "@/features/exam-taking/server/review";
import { getAttemptState } from "@/features/exam-taking/server/state";
import { requireUser } from "@/lib/auth/guard";
import { messages } from "@/lib/i18n";

export const metadata: Metadata = { title: messages.pages.examInfoTitle };

export default async function ExamAttemptPage({
  params,
}: {
  params: Promise<{ attemptId: string }>;
}) {
  await requireUser(["student"]);
  const { attemptId } = await params;
  if (!z.guid().safeParse(attemptId).success) notFound();

  // Egalik, muddat (avto-topshirish) va oq ro'yxat — serverda (get_attempt_state RPC).
  const state = await getAttemptState(attemptId);
  if (!state) notFound();

  if (state.status !== "in_progress") {
    // Tahlil (tanlov, to'g'ri javob, izoh) — faqat topshirilgach va imtihon sozlamalari ruxsat bersa.
    const review = await getAttemptReview(attemptId);
    return <AttemptFinished state={state} review={review} />;
  }
  // key: holat yangilanganda (masalan boshqa qurilmadan) xona toza boshlanadi
  return <ExamRoom key={`${state.attemptId}:${state.deadlineAt}`} initial={state} />;
}
