import "server-only";

import { defineAction } from "@/lib/actions/define-action";
import { createSupabaseServerClient } from "@/lib/supabase/server";

import {
  attemptIdSchema,
  focusEventSchema,
  heartbeatResultSchema,
  heartbeatSchema,
  saveAnswerResultSchema,
  saveAnswerSchema,
  startExamSchema,
  startResultSchema,
  submitResultSchema,
} from "../schemas";
import { attemptRpcError } from "./rpc-errors";

/**
 * O'quvchi imtihon amallari. Har biri: sessiya → rol (student) → Zod → biznes qoida (SQL RPC:
 * egalik, server vaqti, idempotentlik) → audit. Hammasi o'quvchining O'Z sessiyasi bilan:
 * service role ishlatilmaydi, ya'ni RLS va RPC ichidagi auth.uid() tekshiruvi amal qiladi.
 */

export const startExam = defineAction({
  name: "attempt.start",
  roles: ["student"],
  input: startExamSchema,
  rateLimit: { limit: 30, windowMs: 60_000 },
  handler: async ({ input }) => {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("start_exam_attempt", { p_exam: input.examId });
    if (error) throw attemptRpcError(error, "start_exam_attempt");
    return startResultSchema.parse(data);
  },
  audit: {
    entityType: "exam_attempt",
    entityId: (_i, out) => out.attemptId,
    metadata: (i, out) => ({ examId: i.examId, attemptNo: out.attemptNo, created: out.created }),
  },
});

export const saveAnswer = defineAction({
  name: "attempt.answer",
  roles: ["student"],
  input: saveAnswerSchema,
  handler: async ({ input }) => {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("save_answer", {
      p_attempt_question: input.attemptQuestionId,
      // null — javobni tozalash (SQL qabul qiladi; generatsiya qilingan tip uni ko'rsatmaydi)
      p_option: input.optionId as string,
      p_client_seq: input.clientSeq,
      p_idempotency_key: input.idempotencyKey,
    });
    if (error) throw attemptRpcError(error, "save_answer");
    return saveAnswerResultSchema.parse(data);
  },
  // Tanlangan variant auditga yoziladi; to'g'ri-noto'g'riligi esa umuman hisoblanmaydi (faqat topshirgach).
  audit: {
    entityType: "attempt_question",
    entityId: (i) => i.attemptQuestionId,
    metadata: (i, out) => ({
      attemptId: i.attemptId,
      optionId: i.optionId,
      clientSeq: i.clientSeq,
      result: out.status,
    }),
  },
});

/**
 * Heartbeat (20–30 s da bir): faqat vaqt sinxroni va sessiya belgisi yangilanadi. audit_logs ga
 * YOZILMAYDI (60 daqiqalik imtihonda o'quvchi boshiga ~140 yozuv bo'lardi) — oxirgi signal
 * exam_attempts.last_heartbeat_at da, ikki qurilma to'qnashuvi attempt_events jurnalida qoladi.
 */
export const heartbeat = defineAction({
  name: "attempt.heartbeat",
  roles: ["student"],
  input: heartbeatSchema,
  handler: async ({ input }) => {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("attempt_heartbeat", {
      p_attempt: input.attemptId,
      p_session: input.sessionId,
      p_dwell: input.dwell,
    });
    if (error) throw attemptRpcError(error, "attempt_heartbeat");
    return heartbeatResultSchema.parse(data);
  },
  audit: false,
});

export const submitAttempt = defineAction({
  name: "attempt.submit",
  roles: ["student"],
  input: attemptIdSchema,
  handler: async ({ input }) => {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("submit_attempt", { p_attempt: input.attemptId });
    if (error) throw attemptRpcError(error, "submit_attempt");
    return submitResultSchema.parse(data);
  },
  audit: {
    entityType: "exam_attempt",
    entityId: (i) => i.attemptId,
    metadata: (_i, out) => ({
      alreadySubmitted: out.alreadySubmitted,
      autoSubmitted: out.autoSubmitted,
    }),
  },
});

export const logFocusLost = defineAction({
  name: "attempt.focus_lost",
  roles: ["student"],
  input: focusEventSchema,
  rateLimit: { limit: 120, windowMs: 60_000 },
  handler: async ({ input }) => {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("log_attempt_event", {
      p_attempt: input.attemptId,
      p_type: "focus_lost",
      p_idempotency_key: input.idempotencyKey,
      p_client_at: input.clientAt ?? undefined,
    });
    if (error) throw attemptRpcError(error, "log_attempt_event");
    return { logged: Boolean((data as { logged?: boolean } | null)?.logged) };
  },
  audit: {
    entityType: "exam_attempt",
    entityId: (i) => i.attemptId,
    metadata: (_i, out) => ({ logged: out.logged }),
  },
});
