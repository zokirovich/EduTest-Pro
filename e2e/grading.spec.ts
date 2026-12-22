import { randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";

import { adminClient, loadState, type E2EState } from "./support/fixture-data";
import { login } from "./support/helpers";
import { rowsPresent, seedWrite } from "./support/seed";

/**
 * 8-bosqich: avtomatik baholash (haqiqiy Supabase).
 *  - ball faqat serverda: 1 to'g'ri, 1 xato, 1 javobsiz → 2/6, 33.33%, exam_results to'liq;
 *  - "to'liq + javoblar topshirgach": tahlilda tanlov, to'g'ri javob va izoh;
 *  - mijoz soxta ball yuborsa 400, natija o'zgarmaydi; qayta topshirish idempotent;
 *  - "natija ko'rsatilmaydi": ball ham, tahlil ham, izoh ham sahifaga chiqmaydi;
 *  - o'qituvchi natijalar jadvalida to'g'ri/jami va sarflangan vaqt.
 */
test.describe.configure({ mode: "serial", timeout: 180_000 });

const MARK = `E2E-BAHO-${randomUUID().slice(0, 8)}`;
let s: E2EState;
let bankId = "";
let fullExam = "";
let hiddenExam = "";
let attemptId = "";
const correctIds = new Set<string>();

async function createExam(
  title: string,
  resultVisibility: "none" | "percent" | "full",
  answersVisibility: "never" | "after_submit" | "after_end",
) {
  const admin = adminClient();
  const id = randomUUID();
  await seedWrite(
    "exam",
    () =>
      admin.from("exams").insert({
        id,
        organization_id: s.orgId,
        bank_id: bankId,
        created_by: s.teacher.id,
        title,
        status: "active",
        duration_minutes: 30,
        start_at: new Date(Date.now() - 60_000).toISOString(),
        end_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
        question_count: 3,
        question_points: 2,
        max_attempts: 1,
        pass_percent: 50,
        result_visibility: resultVisibility,
        answers_visibility: answersVisibility,
      }),
    rowsPresent(() => admin.from("exams").select("id").eq("id", id)),
  );
  await seedWrite(
    "assignment",
    () => admin.from("exam_assignments").insert({ exam_id: id, student_id: s.student.id }),
    rowsPresent(() => admin.from("exam_assignments").select("exam_id").eq("exam_id", id)),
  );
  return id;
}

test.beforeAll(async () => {
  s = loadState();
  const admin = adminClient();
  bankId = randomUUID();
  await seedWrite(
    "bank",
    () =>
      admin.from("question_banks").insert({
        id: bankId,
        organization_id: s.orgId,
        owner_id: s.teacher.id,
        title: "E2E baholash banki",
      }),
    rowsPresent(() => admin.from("question_banks").select("id").eq("id", bankId)),
  );
  const questions = Array.from({ length: 3 }, (_, i) => ({
    id: randomUUID(),
    bank_id: bankId,
    text: `Baholash savoli ${i + 1}: ${i + 2} + ${i + 2} = ?`,
  }));
  await seedWrite(
    "questions",
    () => admin.from("questions").insert(questions),
    rowsPresent(
      () =>
        admin
          .from("questions")
          .select("id")
          .in(
            "id",
            questions.map((q) => q.id),
          ),
      questions.length,
    ),
  );
  const options = questions.flatMap((q, i) =>
    [0, 1, 2, 3].map((k) => ({
      id: randomUUID(),
      question_id: q.id,
      position: k + 1,
      text: String((i + 2) * 2 + k - 1),
    })),
  );
  await seedWrite(
    "options",
    () => admin.from("question_options").insert(options),
    rowsPresent(
      () =>
        admin
          .from("question_options")
          .select("id")
          .in(
            "id",
            options.map((o) => o.id),
          ),
      options.length,
    ),
  );
  const keys = questions.map((q) => {
    const correct = options.find((o) => o.question_id === q.id && o.position === 2)!.id;
    correctIds.add(correct);
    return { question_id: q.id, correct_option_id: correct, explanation: `${MARK} izoh` };
  });
  await seedWrite(
    "keys",
    () => admin.from("question_answer_keys").insert(keys),
    rowsPresent(
      () =>
        admin
          .from("question_answer_keys")
          .select("question_id")
          .in(
            "question_id",
            keys.map((k) => k.question_id),
          ),
      keys.length,
    ),
  );
  fullExam = await createExam("E2E baholash: to'liq", "full", "after_submit");
  hiddenExam = await createExam("E2E baholash: yashirin", "none", "never");
});

async function asStudent(page: Page) {
  await login(page, s.student.login, s.student.password, s.orgSlug);
  await expect(page).toHaveURL(/\/student$/);
}

async function startExam(page: Page, examId: string) {
  await page.goto(`/student/exams/${examId}`);
  await page.getByTestId("exam-start").click();
  await expect(page).toHaveURL(/\/exam\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId("exam-room")).toHaveAttribute("data-ready", "true", {
    timeout: 30_000,
  });
  return new URL(page.url()).pathname.split("/").pop()!;
}

/** Joriy savolda to'g'ri (yoki ataylab xato) variantni bosadi. Kalitni test biladi, sahifa emas. */
async function choose(page: Page, position: number, correct: boolean) {
  const q = page.locator(`[data-testid="question"][data-position="${position}"]`);
  await expect(q).toBeVisible();
  const ids = await q
    .getByTestId("option")
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.optionId!));
  const target = ids.find((id) => correctIds.has(id) === correct)!;
  await q.locator(`[data-testid="option"][data-option-id="${target}"]`).click();
  await expect(page.getByTestId("sync-indicator")).toHaveAttribute("data-state", "saved");
}

async function submit(page: Page, unanswered: string) {
  await page.getByTestId("exam-finish").click();
  await expect(page.getByTestId("submit-unanswered")).toContainText(unanswered);
  await page.getByTestId("submit-confirm").click();
  await expect(page.getByTestId("attempt-finished")).toBeVisible({ timeout: 30_000 });
}

test("ball serverda: 1 to'g'ri, 1 xato, 1 javobsiz → 2/6, 33.33%; tahlilda kalit va izoh", async ({
  page,
}) => {
  await asStudent(page);
  attemptId = await startExam(page, fullExam);
  await choose(page, 1, true);
  await page.keyboard.press("ArrowRight");
  await choose(page, 2, false);
  await submit(page, "1 ta");

  await expect(page.getByTestId("attempt-score")).toContainText("2 / 6 ball");
  await expect(page.getByTestId("attempt-score")).toContainText("33.33%");
  await expect(page.getByTestId("attempt-counts")).toContainText("To'g'ri: 1");
  await expect(page.getByTestId("attempt-counts")).toContainText("Noto'g'ri: 1");
  await expect(page.getByTestId("attempt-counts")).toContainText("Javobsiz: 1");
  await expect(page.getByTestId("attempt-total")).toHaveText("Jami savollar: 3");
  await expect(page.getByTestId("attempt-time-spent")).toContainText("Sarflangan vaqt:");

  const items = page.getByTestId("review-item");
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).toHaveAttribute("data-state", "correct");
  await expect(items.nth(1)).toHaveAttribute("data-state", "wrong");
  await expect(items.nth(2)).toHaveAttribute("data-state", "unanswered");
  await expect(page.locator('[data-testid="review-option"][data-correct="true"]')).toHaveCount(3);
  await expect(page.getByTestId("review-explanation")).toHaveCount(3);
  await expect(page.getByTestId("review-explanation").first()).toContainText(MARK);

  const { data: res, error } = await adminClient()
    .from("exam_results")
    .select(
      "score, max_score, percent, correct_count, wrong_count, unanswered_count, total_count, passed, time_spent_seconds, submitted_at, auto_submitted",
    )
    .eq("attempt_id", attemptId)
    .single();
  expect(error).toBeNull();
  expect(res).toMatchObject({
    correct_count: 1,
    wrong_count: 1,
    unanswered_count: 1,
    total_count: 3,
    passed: false,
    auto_submitted: false,
  });
  expect(Number(res!.score)).toBe(2);
  expect(Number(res!.max_score)).toBe(6);
  expect(Number(res!.percent)).toBe(33.33);
  expect(res!.time_spent_seconds).toBeGreaterThanOrEqual(0);
  expect(res!.time_spent_seconds).toBeLessThan(30 * 60);
  expect(res!.submitted_at).toBeTruthy();
});

test("mijoz soxta ball yuborsa 400; qayta topshirish natijani o'zgartirmaydi", async ({ page }) => {
  await asStudent(page);
  await page.goto(`/exam/${attemptId}`);
  await expect(page.getByTestId("attempt-finished")).toBeVisible();
  const headers = { "content-type": "application/json", origin: new URL(page.url()).origin };

  const fake = await page.request.post(`/api/attempts/${attemptId}/submit`, {
    headers,
    data: { score: 6, maxScore: 6, percent: 100, passed: true },
  });
  expect(fake.status()).toBe(400);
  expect(((await fake.json()) as { error: { code: string } }).error.code).toBe("VALIDATION");

  const { data: aq } = await adminClient()
    .from("attempt_questions")
    .select("id")
    .eq("attempt_id", attemptId)
    .eq("position", 2)
    .single();
  const fakeAnswer = await page.request.post(`/api/attempts/${attemptId}/answers`, {
    headers,
    data: {
      attemptQuestionId: aq!.id,
      optionId: null,
      clientSeq: 10,
      idempotencyKey: randomUUID(),
      isCorrect: true,
      awardedPoints: 2,
    },
  });
  expect(fakeAnswer.status()).toBe(400);

  const again = await page.request.post(`/api/attempts/${attemptId}/submit`, { headers, data: {} });
  expect(again.status()).toBe(200);
  expect(
    ((await again.json()) as { data: { alreadySubmitted: boolean } }).data.alreadySubmitted,
  ).toBe(true);

  const { data: rows } = await adminClient()
    .from("exam_results")
    .select("score, percent")
    .eq("attempt_id", attemptId);
  expect(rows).toHaveLength(1);
  expect(Number(rows![0]!.score)).toBe(2);
  expect(Number(rows![0]!.percent)).toBe(33.33);
});

test("natija ko'rsatilmaydi: ball, tahlil va izoh sahifaga chiqmaydi (lekin serverda baholangan)", async ({
  page,
}) => {
  await asStudent(page);
  const hiddenAttempt = await startExam(page, hiddenExam);
  await choose(page, 1, true);
  await submit(page, "2 ta");
  await expect(page.getByTestId("attempt-result-hidden")).toBeVisible();
  await expect(page.getByTestId("attempt-score")).toHaveCount(0);
  await expect(page.getByTestId("attempt-review")).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("attempt-finished")).toBeVisible();
  expect(await page.content()).not.toContain(MARK);

  const { data: res } = await adminClient()
    .from("exam_results")
    .select("correct_count, total_count")
    .eq("attempt_id", hiddenAttempt)
    .single();
  expect(res).toEqual({ correct_count: 1, total_count: 3 });
});

test("o'qituvchi natijalar jadvalida to'g'ri javoblar sonini ko'radi", async ({ page }) => {
  await login(page, s.teacher.email, s.teacher.password);
  await expect(page).toHaveURL(/\/teacher$/);
  await page.goto("/teacher/results");
  for (const title of ["E2E baholash: to'liq", "E2E baholash: yashirin"]) {
    const row = page.getByTestId("result-row").filter({ hasText: title });
    await expect(row).toHaveCount(1);
    await expect(row.getByTestId("result-correct")).toHaveText("1");
  }
});
