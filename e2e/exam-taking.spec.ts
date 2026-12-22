import { randomUUID } from "node:crypto";

import { expect, test, type Page, type Response } from "@playwright/test";

import { adminClient, loadState, type E2EState } from "./support/fixture-data";
import { login } from "./support/helpers";
import { rowsPresent, seedWrite } from "./support/seed";

/**
 * 7-bosqich: o'quvchi imtihon oynasi (haqiqiy Supabase).
 *  - boshlash; sahifa yangilansa variant (savol va variant tartibi) va javoblar o'zgarmaydi;
 *  - offline'da javob berish → internet qaytganda tartib bilan sinxronlanadi;
 *  - tarmoq javoblarida (HTML, RSC, API, JS) to'g'ri javob yoki izoh YO'Q;
 *  - ikki qurilma ogohlantirishi, anti-cheat qaydi;
 *  - tasdiqlab topshirish, topshirilgach tahrir rad etiladi;
 *  - vaqt tugashida avtomatik topshirish (server vaqti bo'yicha).
 */
test.describe.configure({ mode: "serial", timeout: 300_000 });

const MARK = `E2E-IZOH-${randomUUID().slice(0, 8)}`; // to'g'ri javob izohi: tarmoqda chiqmasligi kerak
let s: E2EState;
let bankId = "";
let examId = "";
let attemptId = "";
let attemptUrl = "";
const correctOptionIds = new Set<string>();

async function createExam(
  title: string,
  opts: { endInMs: number; antiCheat: boolean; questionCount: number },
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
        end_at: new Date(Date.now() + opts.endInMs).toISOString(),
        question_count: opts.questionCount,
        question_points: 2,
        max_attempts: 1,
        anti_cheat: opts.antiCheat,
        result_visibility: "full",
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
        title: "E2E imtihon oynasi banki",
      }),
    rowsPresent(() => admin.from("question_banks").select("id").eq("id", bankId)),
  );
  const questions = Array.from({ length: 8 }, (_, i) => ({
    id: randomUUID(),
    bank_id: bankId,
    text: `Oyna savoli ${i + 1}: ${i + 1} × 3 = ?`,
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
      text: String((i + 1) * 3 + k - 1),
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
    correctOptionIds.add(correct);
    return {
      question_id: q.id,
      correct_option_id: correct,
      explanation: `${MARK} to'g'ri javob izohi`,
    };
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
  examId = await createExam("E2E imtihon oynasi", {
    endInMs: 24 * 3600_000,
    antiCheat: true,
    questionCount: 5,
  });
});

async function asStudent(page: Page) {
  await login(page, s.student.login, s.student.password, s.orgSlug);
  await expect(page).toHaveURL(/\/student$/);
}

async function roomReady(page: Page) {
  await expect(page.getByTestId("exam-room")).toHaveAttribute("data-ready", "true", {
    timeout: 30_000,
  });
}

/** Ekrandagi variant: savollar matni va har savoldagi variantlar tartibi (ro'yxat rejimida). */
async function variantSnapshot(page: Page) {
  await page.getByTestId("mode-list").click();
  await expect(page.getByTestId("question")).toHaveCount(5);
  const snap = await page.getByTestId("question").evaluateAll((els) =>
    els.map((el) => ({
      text: el.querySelector('[data-testid="question-text"]')?.textContent ?? "",
      options: [...el.querySelectorAll('[data-testid="option"]')].map(
        (o) => (o as HTMLElement).dataset.optionId,
      ),
    })),
  );
  await page.getByTestId("mode-single").click();
  return snap;
}

const question = (page: Page, position: number) =>
  page.locator(`[data-testid="question"][data-position="${position}"]`);
const optionAt = (page: Page, position: number, index: number) =>
  question(page, position).getByTestId("option").nth(index);

async function dbAnswers(id: string) {
  const { data, error } = await adminClient()
    .from("student_answers")
    .select("selected_option_id, attempt_question_id, client_seq")
    .eq("attempt_id", id);
  if (error) throw new Error(error.message);
  return data;
}

test("boshlash: ma'lumot sahifasi → imtihon oynasi (nom, o'quvchi, server taymeri)", async ({
  page,
}) => {
  await asStudent(page);
  await page.goto(`/student/exams/${examId}`);
  await expect(page.getByTestId("anti-cheat-notice")).toBeVisible();
  await expect(page.getByTestId("exam-start")).toBeEnabled();
  await page.getByTestId("exam-start").click();
  await expect(page).toHaveURL(/\/exam\/[0-9a-f-]{36}$/);
  attemptUrl = new URL(page.url()).pathname;
  attemptId = attemptUrl.split("/").pop()!;
  await roomReady(page);

  await expect(page.getByTestId("exam-title")).toHaveText("E2E imtihon oynasi");
  await expect(page.getByTestId("exam-student")).toContainText(s.student.fullName);
  await expect(page.getByTestId("exam-timer")).toHaveText(/^(30:00|29:[0-5]\d)$/);
  await expect(page.getByTestId("nav-item")).toHaveCount(5);
  // Menyu/sidebar yo'q — chalg'itmaydigan oyna
  await expect(page.getByRole("navigation", { name: "Asosiy menyu" })).toHaveCount(0);

  // Deadline serverda: min(boshlanish + 30 daq, imtihon tugashi)
  const { data } = await adminClient()
    .from("exam_attempts")
    .select("started_at, deadline_at")
    .eq("id", attemptId)
    .single();
  const span = Date.parse(data!.deadline_at) - Date.parse(data!.started_at);
  expect(span).toBe(30 * 60_000);
});

test("yangilash: variant o'zgarmaydi, javob va holat saqlanadi; klaviatura ishlaydi", async ({
  page,
}) => {
  await asStudent(page);
  await page.goto(attemptUrl);
  await roomReady(page);
  const before = await variantSnapshot(page);

  await optionAt(page, 1, 0).click();
  await expect(page.getByTestId("sync-indicator")).toHaveAttribute("data-state", "saved");
  // Klaviatura: → keyingi savol, "3" — C varianti, belgilash
  await page.keyboard.press("ArrowRight");
  await expect(question(page, 2)).toBeVisible();
  await page.keyboard.press("3");
  await expect(optionAt(page, 2, 2)).toHaveAttribute("data-selected", "true");
  await question(page, 2).getByTestId("question-flag").click();
  await expect(page.getByTestId("sync-indicator")).toHaveAttribute("data-state", "saved");

  await page.reload();
  await roomReady(page);
  const after = await variantSnapshot(page);
  expect(after).toEqual(before); // savollar ham, variantlar tartibi ham bir xil

  await expect(question(page, 2)).toBeVisible(); // joriy savol tiklandi
  await expect(optionAt(page, 2, 2)).toHaveAttribute("data-selected", "true");
  const nav = page.getByTestId("nav-item");
  await expect(nav.nth(0)).toHaveAttribute("data-state", "answered");
  await expect(nav.nth(1)).toHaveAttribute("data-state", "current");
  await page.getByTestId("nav-item").nth(2).click();
  await expect(nav.nth(1)).toHaveAttribute("data-state", "flagged");

  const rows = await dbAnswers(attemptId);
  expect(rows).toHaveLength(2);
  const { count } = await adminClient()
    .from("exam_attempts")
    .select("id", { count: "exact", head: true })
    .eq("exam_id", examId);
  expect(count).toBe(1); // qayta yuklash yangi urinish/variant yaratmadi
});

test("offline: javoblar qurilmada navbatda, internet qaytganda sinxronlanadi", async ({
  page,
  context,
}) => {
  await asStudent(page);
  await page.goto(attemptUrl);
  await roomReady(page);
  await page.getByTestId("nav-item").nth(2).click();
  await expect(page.getByTestId("sync-indicator")).toHaveAttribute("data-state", "saved");

  await context.setOffline(true);
  await optionAt(page, 3, 1).click();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("d");
  await expect(page.getByTestId("sync-indicator")).toHaveAttribute("data-state", "offline");
  await expect(page.getByTestId("exam-offline")).toBeVisible();
  await expect(optionAt(page, 4, 3)).toHaveAttribute("data-selected", "true"); // optimistik
  expect(await dbAnswers(attemptId)).toHaveLength(2); // serverga hali yetmagan

  await context.setOffline(false);
  await expect(page.getByTestId("sync-indicator")).toHaveAttribute("data-state", "saved", {
    timeout: 30_000,
  });
  const rows = await dbAnswers(attemptId);
  expect(rows).toHaveLength(4);
  const q3 = await optionAt(page, 4, 3).getAttribute("data-option-id");
  expect(rows.map((r) => r.selected_option_id)).toContain(q3);
});

test("tarmoq javoblarida to'g'ri javob yo'q (HTML, RSC, API, JS)", async ({ page }) => {
  const bodies: { url: string; type: string; text: string }[] = [];
  const collect = async (res: Response) => {
    const type = res.request().resourceType();
    if (!["document", "fetch", "xhr", "script"].includes(type)) return;
    try {
      bodies.push({ url: res.url(), type, text: await res.text() });
    } catch {
      /* oqim yopilgan */
    }
  };
  page.on("response", (r) => void collect(r));
  await asStudent(page);
  await page.goto(attemptUrl);
  await roomReady(page);
  await optionAt(page, 1, 1).click();
  await expect(page.getByTestId("sync-indicator")).toHaveAttribute("data-state", "saved");
  await page.waitForTimeout(1000);

  const examResponses = bodies.filter(
    (b) => b.text.includes(attemptId) || b.url.includes("/api/attempts/"),
  );
  expect(examResponses.length).toBeGreaterThan(0);
  const leaks = bodies.filter(
    (b) =>
      b.text.includes(MARK) ||
      /["'](correct_option_id|correctOptionId|is_correct|isCorrect|explanation|answer_key)["']\s*:/.test(
        b.text,
      ),
  );
  expect(leaks.map((l) => `${l.type} ${l.url}`)).toEqual([]);

  // Javob saqlash javobi ham to'g'ri/noto'g'rini aytmaydi
  const api = bodies.filter((b) => b.url.includes("/api/attempts/") && b.url.endsWith("/answers"));
  expect(api.length).toBeGreaterThan(0);
  for (const b of api) {
    const data = (JSON.parse(b.text) as { data: Record<string, unknown> }).data;
    expect(Object.keys(data).sort()).toEqual(["clientSeq", "optionId", "serverNow", "status"]);
  }

  // Kalitga mos variant boshqalardan farqlanmaydi: DOM'dagi har bir variant bir xil atributlarga ega
  const attrs = await page.getByTestId("option").evaluateAll((els) =>
    els.map((e) =>
      [...e.attributes]
        .map((a) => a.name)
        .sort()
        .join(","),
    ),
  );
  expect(new Set(attrs).size).toBe(1);
  const shownIds = await page
    .getByTestId("option")
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.optionId));
  expect(shownIds.filter((id) => correctOptionIds.has(id!))).toHaveLength(1); // bitta savol, bitta kalit — belgisiz
});

test("ikki qurilma ogohlantirishi va anti-cheat qaydi", async ({ page, browser }) => {
  await asStudent(page);
  await page.goto(attemptUrl);
  await roomReady(page);

  const other = await browser.newContext();
  const page2 = await other.newPage();
  await asStudent(page2);
  await page2.goto(attemptUrl);
  await roomReady(page2);
  await expect(page2.getByTestId("exam-conflict")).toBeVisible({ timeout: 30_000 });
  await other.close();

  // Anti-cheat: oynadan chiqish — o'quvchi bloklanmaydi, faqat qayd etiladi
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect
    .poll(
      async () => {
        const { data } = await adminClient()
          .from("exam_attempts")
          .select("focus_lost_count")
          .eq("id", attemptId)
          .single();
        return data?.focus_lost_count ?? 0;
      },
      { timeout: 30_000 },
    )
    .toBeGreaterThanOrEqual(1);
  const { count } = await adminClient()
    .from("attempt_events")
    .select("id", { count: "exact", head: true })
    .eq("attempt_id", attemptId)
    .eq("type", "session_conflict");
  expect(count).toBeGreaterThanOrEqual(1);
});

test("yakunlash: tasdiqlash oynasi, topshirilgach tahrir server tomonidan rad etiladi", async ({
  page,
}) => {
  await asStudent(page);
  await page.goto(attemptUrl);
  await roomReady(page);
  await page.getByTestId("exam-finish").click();
  await expect(page.getByTestId("submit-dialog")).toBeVisible();
  await expect(page.getByTestId("submit-unanswered")).toContainText("1 ta"); // 5 tadan 4 tasiga javob berilgan
  await page.getByTestId("submit-confirm").click();
  await expect(page.getByTestId("attempt-finished")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("attempt-finished-title")).toHaveText("Imtihon topshirildi");
  await expect(page.getByTestId("attempt-score")).toBeVisible();

  const { data: att } = await adminClient()
    .from("exam_attempts")
    .select("status, auto_submitted")
    .eq("id", attemptId)
    .single();
  expect(att).toEqual({ status: "graded", auto_submitted: false });

  // Topshirilgandan keyin API orqali o'zgartirishga urinish
  const rows = await dbAnswers(attemptId);
  const res = await page.request.post(`/api/attempts/${attemptId}/answers`, {
    headers: { "content-type": "application/json", origin: new URL(page.url()).origin },
    data: {
      attemptQuestionId: rows[0]!.attempt_question_id,
      optionId: null,
      clientSeq: Number.MAX_SAFE_INTEGER - 1,
      idempotencyKey: randomUUID(),
    },
  });
  const body = (await res.json()) as { ok: boolean; data?: { status: string } };
  expect(["closed", "time_up"]).toContain(body.data?.status);
  const after = await dbAnswers(attemptId);
  expect(
    after.find((r) => r.attempt_question_id === rows[0]!.attempt_question_id)?.selected_option_id,
  ).toBe(rows[0]!.selected_option_id);

  // Ma'lumot sahifasi: urinishlar tugagan, natijaga havola
  await page.goto(`/student/exams/${examId}`);
  await expect(page.getByTestId("exam-blocked")).toBeVisible();
  await expect(page.getByTestId("exam-view-result")).toBeVisible();
});

test("vaqt tugashi: server deadline'ida avtomatik topshiriladi, kechikkan javob rad etiladi", async ({
  page,
}) => {
  // Imtihon 90 soniyadan keyin tugaydi → deadline = min(boshlanish + 30 daq, tugash) — bir necha o'n soniya
  const shortExam = await createExam("E2E qisqa imtihon", {
    endInMs: 90_000,
    antiCheat: false,
    questionCount: 3,
  });
  await asStudent(page);
  await page.goto(`/student/exams/${shortExam}`);
  await page.getByTestId("exam-start").click();
  await expect(page).toHaveURL(/\/exam\/[0-9a-f-]{36}$/);
  const shortAttempt = new URL(page.url()).pathname.split("/").pop()!;
  await roomReady(page);
  await expect(page.getByTestId("exam-timer")).toHaveText(/^0[01]:[0-5]\d$/);
  await optionAt(page, 1, 0).click();
  await expect(page.getByTestId("sync-indicator")).toHaveAttribute("data-state", "saved");

  // Vaqt tugaydi — sahifa o'zi topshiradi va natija ko'rinishiga o'tadi
  await expect(page.getByTestId("attempt-finished-title")).toHaveText("Vaqt tugadi", {
    timeout: 150_000,
  });
  const { data: att } = await adminClient()
    .from("exam_attempts")
    .select("status, auto_submitted, submitted_at, deadline_at")
    .eq("id", shortAttempt)
    .single();
  expect(att?.status).toBe("graded");
  expect(att?.auto_submitted).toBe(true);
  expect(Date.parse(att!.submitted_at!)).toBeLessThanOrEqual(Date.parse(att!.deadline_at));

  // Kechikkan javob (masalan, qurilmada qolib ketgan navbatdan) rad etiladi
  const { data: aq } = await adminClient()
    .from("attempt_questions")
    .select("id")
    .eq("attempt_id", shortAttempt)
    .limit(1)
    .single();
  const res = await page.request.post(`/api/attempts/${shortAttempt}/answers`, {
    headers: { "content-type": "application/json", origin: new URL(page.url()).origin },
    data: {
      attemptQuestionId: aq!.id,
      optionId: null,
      clientSeq: Number.MAX_SAFE_INTEGER - 1,
      idempotencyKey: randomUUID(),
    },
  });
  const body = (await res.json()) as { data?: { status: string } };
  expect(["closed", "time_up"]).toContain(body.data?.status);
});

test("begona urinish va o'qituvchi: imtihon oynasi ochilmaydi", async ({ page }) => {
  await login(page, s.teacher.email, s.teacher.password);
  await expect(page).toHaveURL(/\/teacher$/);
  await page.goto(attemptUrl);
  await expect(page).toHaveURL(/\/teacher$/); // o'qituvchi /exam ga kira olmaydi
  // O'qituvchi imtihon sahifasida anti-cheat belgisi (faqat natijada)
  await page.goto(`/teacher/exams/${examId}`);
  await expect(page.getByTestId("exam-focus-flagged")).toHaveText("1");
});
