import type { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

import { createDefineAction, type ActionDeps } from "@/lib/actions/create-define-action";
import type { SessionUser } from "@/lib/auth/types";
import { runJsonAction } from "@/lib/http/action-route";

import { formatDuration, formatPoints, reviewState } from "./lib/result";
import {
  attemptIdSchema,
  attemptStateSchema,
  focusEventSchema,
  heartbeatSchema,
  saveAnswerSchema,
} from "./schemas";

/*
 * 8-bosqich: ball faqat serverda. Mijoz soxta "score/isCorrect/percent" yuborsa so'rov
 * validatsiyada to'xtaydi — RPC (baza) umuman chaqirilmaydi.
 */

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const Q = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const O = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const K = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

const FAKE = { score: 100, maxScore: 100, percent: 100, passed: true, isCorrect: true, correct: 5 };

const student: SessionUser = {
  id: "22222222-2222-4222-8222-222222222222",
  email: "s@test.uz",
  organizationId: "33333333-3333-4333-8333-333333333333",
  login: "student.1",
  role: "student",
  fullName: "O'quvchi",
  mustChangePassword: false,
};

function makeSubmit() {
  const deps: ActionDeps = {
    getSession: async () => student,
    getRequestMeta: async () => ({ ip: "10.0.0.1", userAgent: "vitest", requestId: "r" }),
    writeAudit: vi.fn(async () => undefined),
    checkRateLimit: async () => true,
    logError: vi.fn(),
  };
  const rpc = vi.fn(async (input: { attemptId: string }) => ({ attemptId: input.attemptId }));
  const action = createDefineAction(deps)({
    name: "attempt.submit",
    roles: ["student"],
    input: attemptIdSchema,
    handler: async ({ input }) => rpc(input),
    audit: { entityType: "exam_attempt", entityId: (input) => input.attemptId },
  });
  return { action, rpc };
}

function jsonRequest(body: unknown) {
  return {
    headers: new Headers({
      "content-type": "application/json",
      origin: "http://localhost:3000",
      host: "localhost:3000",
      "sec-fetch-site": "same-origin",
    }),
    json: async () => body,
  } as unknown as NextRequest;
}

describe("baholash: mijoz soxta ball yubora olmaydi", () => {
  it("topshirish: faqat {attemptId}; soxta ball maydoni bo'lsa rad etiladi", () => {
    expect(attemptIdSchema.safeParse({ attemptId: A }).success).toBe(true);
    for (const [k, v] of Object.entries(FAKE)) {
      expect(attemptIdSchema.safeParse({ attemptId: A, [k]: v }).success).toBe(false);
    }
  });

  it("javob saqlash: to'g'ri/ball maydonlari qabul qilinmaydi", () => {
    const ok = { attemptId: A, attemptQuestionId: Q, optionId: O, clientSeq: 1, idempotencyKey: K };
    expect(saveAnswerSchema.safeParse(ok).success).toBe(true);
    expect(saveAnswerSchema.safeParse({ ...ok, isCorrect: true }).success).toBe(false);
    expect(saveAnswerSchema.safeParse({ ...ok, awardedPoints: 2 }).success).toBe(false);
    expect(
      heartbeatSchema.safeParse({ attemptId: A, sessionId: "abcdefgh", score: 1 }).success,
    ).toBe(false);
    expect(
      focusEventSchema.safeParse({ attemptId: A, idempotencyKey: K, percent: 1 }).success,
    ).toBe(false);
  });

  it("API: soxta ball bilan topshirish → 400, baza chaqirilmaydi", async () => {
    const { action, rpc } = makeSubmit();
    const res = await runJsonAction(jsonRequest(FAKE), { attemptId: A }, action);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { ok: boolean; error: { code: string } };
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe("VALIDATION");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("API: oddiy topshirish → 200, bazaga faqat attemptId boradi", async () => {
    const { action, rpc } = makeSubmit();
    const res = await runJsonAction(jsonRequest({}), { attemptId: A }, action);
    expect(res.status).toBe(200);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls[0]![0]).toEqual({ attemptId: A });
  });

  it("API: URL'dagi urinish id'sini tanadagi qiymat almashtira olmaydi", async () => {
    const { action, rpc } = makeSubmit();
    await runJsonAction(jsonRequest({ attemptId: Q }), { attemptId: A }, action);
    expect(rpc.mock.calls[0]![0]).toEqual({ attemptId: A });
  });

  it("holat sxemasi: natijada ortiqcha (kalit) maydon bo'lsa ham mijozga o'tmaydi", () => {
    const parsed = attemptStateSchema.parse({
      attemptId: A,
      examId: A,
      examTitle: "Imtihon",
      studentName: "Ali",
      attemptNo: 1,
      status: "submitted",
      autoSubmitted: false,
      startedAt: "2026-12-11T10:00:00+05:00",
      deadlineAt: "2026-12-11T10:30:00+05:00",
      submittedAt: "2026-12-11T10:20:00+05:00",
      serverNow: "2026-12-11T10:21:00+05:00",
      antiCheat: false,
      questionCount: 5,
      result: {
        score: "6.00",
        maxScore: "10.00",
        percent: "60.00",
        passed: true,
        correct: 3,
        wrong: 1,
        unanswered: 1,
        totalCount: 5,
        timeSpentSeconds: 1200,
        correctOptionId: O,
      },
      questions: [],
      answers: [],
      correctOptionId: O,
    });
    expect(JSON.stringify(parsed)).not.toContain(O);
    expect(parsed.result?.percent).toBe(60);
    expect(parsed.result?.totalCount).toBe(5);
  });
});

describe("natija ko'rinishi yordamchilari", () => {
  it("sarflangan vaqt o'zbekcha", () => {
    expect(formatDuration(0)).toBe("0 soniya");
    expect(formatDuration(45)).toBe("45 soniya");
    expect(formatDuration(60)).toBe("1 daqiqa");
    expect(formatDuration(65)).toBe("1 daqiqa 5 soniya");
    expect(formatDuration(1800)).toBe("30 daqiqa");
    expect(formatDuration(3600)).toBe("1 soat");
    expect(formatDuration(3720)).toBe("1 soat 2 daqiqa");
    expect(formatDuration(-5)).toBe("0 soniya");
    expect(formatDuration(Number.NaN)).toBe("0 soniya");
  });

  it("ball ortiqcha nollarsiz", () => {
    expect(formatPoints(6)).toBe("6");
    expect(formatPoints(6.5)).toBe("6.5");
    expect(formatPoints(33.333)).toBe("33.33");
    expect(formatPoints(Number.NaN)).toBe("0");
  });

  it("savol holati: to'g'ri / xato / javobsiz / neytral", () => {
    expect(reviewState({ selectedOptionId: O, isCorrect: true })).toBe("correct");
    expect(reviewState({ selectedOptionId: O, isCorrect: false })).toBe("wrong");
    expect(reviewState({ selectedOptionId: null, isCorrect: false })).toBe("unanswered");
    expect(reviewState({ selectedOptionId: null, isCorrect: null })).toBe("neutral");
  });
});
