import { randomUUID } from "node:crypto";

import { expect, test, type Browser, type Page } from "@playwright/test";

import { adminClient, loadState, randomPassword, type E2EState } from "./support/fixture-data";
import { login } from "./support/helpers";
import { rowsPresent, seedAuthUser, seedWrite } from "./support/seed";

/**
 * 10-bosqich (xavfsizlik, docs/security.md):
 *  - XSS: savol, variant va izoh matnidagi HTML/JS o'qituvchi bank sahifasida, o'quvchi imtihon
 *    oynasida va natija sahifasida, o'qituvchining batafsil natijasida ODDIY MATN bo'lib chiqadi;
 *  - IDOR: boshqa o'qituvchi URL'dagi id ni bilsa ham bank, savol, imtihon, tahlil, natija va
 *    o'quvchi sahifalarini ocha olmaydi ("Sahifa topilmadi"), eksportda begona natija yo'q.
 *    Har bir URL avval EGASI bilan ochilib ko'riladi — test "hamma uchun 404" bo'lib qolmasin.
 */
test.describe.configure({ mode: "serial", timeout: 300_000 });

const TAG = randomUUID().replace(/-/g, "").slice(0, 6);
const MARK_IMG = `XSS-${TAG} <img src=x onerror="window.__xss=1"> rasm savoli`;
const MARK_SCRIPT = `XSS-${TAG} <script>window.__xss=2</script> skript savoli`;
const OPT_BOLD = "<b>qalin</b>";
const OPT_SVG = `<svg onload="window.__xss=3">`;
const EXPLANATION = `<iframe src="javascript:window.__xss=4"></iframe> izoh`;
const BANK_TITLE = `Xavfsizlik banki ${TAG}`;
const EXAM_TITLE = `Xavfsizlik imtihoni ${TAG}`;

let s: E2EState;
let bankId = "";
let examId = "";
let attemptId = "";
const questionIds: string[] = [];
const student = {
  id: "",
  login: `secs${TAG}`,
  password: randomPassword(),
  fullName: `Xavfsiz Talaba ${TAG}`,
};
const intruder = { id: "", email: "", password: randomPassword() };

async function seedUser(
  loginName: string,
  fullName: string,
  role: "teacher" | "student",
  email: string,
  password: string,
): Promise<string> {
  const admin = adminClient();
  const id = await seedAuthUser(admin, { email, password });
  await seedWrite(
    `${loginName} profile`,
    () =>
      admin.from("profiles").insert({
        id,
        organization_id: s.orgId,
        login: loginName,
        full_name: fullName,
        must_change_password: false,
      }),
    rowsPresent(() => admin.from("profiles").select("id").eq("id", id)),
  );
  await seedWrite(
    `${loginName} member`,
    () =>
      admin.from("organization_members").insert({ organization_id: s.orgId, user_id: id, role }),
    rowsPresent(() => admin.from("organization_members").select("user_id").eq("user_id", id)),
  );
  return id;
}

test.beforeAll(async () => {
  test.setTimeout(300_000);
  s = loadState();
  const admin = adminClient();

  // Alohida o'quvchi (sinfsiz, imtihon to'g'ridan-to'g'ri tayinlanadi) va "begona" o'qituvchi.
  // Email naqshi *@<orgSlug>.edutest.local — teardown o'chiradi.
  student.id = await seedUser(
    student.login,
    student.fullName,
    "student",
    `${student.login}@${s.orgSlug}.edutest.local`,
    student.password,
  );
  const intruderLogin = `seci${TAG}`;
  intruder.email = `${intruderLogin}@${s.orgSlug}.edutest.local`;
  intruder.id = await seedUser(
    intruderLogin,
    `Begona O'qituvchi ${TAG}`,
    "teacher",
    intruder.email,
    intruder.password,
  );

  // Umumiy E2E o'qituvchisining banki: 2 ta savol, matnida HTML/JS
  bankId = randomUUID();
  await seedWrite(
    "bank",
    () =>
      admin.from("question_banks").insert({
        id: bankId,
        organization_id: s.orgId,
        owner_id: s.teacher.id,
        title: BANK_TITLE,
      }),
    rowsPresent(() => admin.from("question_banks").select("id").eq("id", bankId)),
  );
  const questions = [MARK_IMG, MARK_SCRIPT].map((text) => ({
    id: randomUUID(),
    bank_id: bankId,
    text,
  }));
  questionIds.push(...questions.map((q) => q.id));
  await seedWrite(
    "questions",
    () => admin.from("questions").insert(questions),
    rowsPresent(() => admin.from("questions").select("id").in("id", questionIds), 2),
  );
  const options = questions.flatMap((q) =>
    [OPT_BOLD, OPT_SVG, "oddiy javob", "boshqa javob"].map((text, k) => ({
      id: randomUUID(),
      question_id: q.id,
      position: k + 1,
      text,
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
  const keys = questions.map((q) => ({
    question_id: q.id,
    correct_option_id: options.find((o) => o.question_id === q.id && o.position === 1)!.id,
    explanation: EXPLANATION,
  }));
  await seedWrite(
    "keys",
    () => admin.from("question_answer_keys").insert(keys),
    rowsPresent(
      () => admin.from("question_answer_keys").select("question_id").in("question_id", questionIds),
      2,
    ),
  );

  examId = randomUUID();
  await seedWrite(
    "exam",
    () =>
      admin.from("exams").insert({
        id: examId,
        organization_id: s.orgId,
        bank_id: bankId,
        created_by: s.teacher.id,
        title: EXAM_TITLE,
        status: "active",
        duration_minutes: 30,
        start_at: new Date(Date.now() - 60_000).toISOString(),
        end_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
        question_count: 2,
        question_points: 1,
        max_attempts: 1,
        anti_cheat: false,
        result_visibility: "full",
      }),
    rowsPresent(() => admin.from("exams").select("id").eq("id", examId)),
  );
  await seedWrite(
    "assignment",
    () => admin.from("exam_assignments").insert({ exam_id: examId, student_id: student.id }),
    rowsPresent(() => admin.from("exam_assignments").select("exam_id").eq("exam_id", examId)),
  );
});

/** Sahifada kiritilgan HTML element bo'lib chizilmagan va JS bajarilmagan bo'lishi shart. */
async function expectNoInjection(page: Page) {
  // 1) Element sifatida chizilmagan (React matnni escape qiladi)
  await expect(page.locator('img[src="x"]')).toHaveCount(0);
  await expect(page.locator("svg[onload]")).toHaveCount(0);
  await expect(page.locator('iframe[src^="javascript:"]')).toHaveCount(0);
  await expect(page.locator("b", { hasText: /^qalin$/ })).toHaveCount(0);
  const injectedScript = await page.evaluate(() =>
    [...document.scripts].some((el) => (el.textContent ?? "").trim().startsWith("window.__xss")),
  );
  expect(injectedScript).toBe(false);
  // 2) JS bajarilmagan (CSP ham inline skript va hodisa atributlarini bloklaydi)
  expect(
    await page.evaluate(() => (window as unknown as { __xss?: number }).__xss),
  ).toBeUndefined();
}

/** Kutilmagan alert/confirm oynasi chiqsa test yiqiladi. */
function failOnDialog(page: Page) {
  page.on("dialog", async (dialog) => {
    await dialog.dismiss();
    throw new Error(`Kutilmagan dialog: ${dialog.message()}`);
  });
}

test("XSS: o'qituvchi bank sahifasida savol matni oddiy matn", async ({ page }) => {
  failOnDialog(page);
  await login(page, s.teacher.email, s.teacher.password);
  await expect(page).toHaveURL(/\/teacher$/);
  await page.goto(`/teacher/banks/${bankId}`);
  await expect(page.getByText(`XSS-${TAG} <img src=x onerror=`).first()).toBeVisible();
  await expect(page.getByText(`XSS-${TAG} <script>window.__xss=2</script>`).first()).toBeVisible();
  await expectNoInjection(page);
});

test("XSS: o'quvchi imtihon oynasida va natija sahifasida savol, variant, izoh oddiy matn", async ({
  page,
}) => {
  failOnDialog(page);
  await login(page, student.login, student.password, s.orgSlug);
  await expect(page).toHaveURL(/\/student$/);
  await page.goto(`/student/exams/${examId}`);
  await page.getByTestId("exam-start").click();
  await expect(page).toHaveURL(/\/exam\/[0-9a-f-]{36}$/);
  attemptId = new URL(page.url()).pathname.split("/").pop()!;
  await expect(page.getByTestId("exam-room")).toHaveAttribute("data-ready", "true", {
    timeout: 30_000,
  });

  await page.getByTestId("mode-list").click();
  await expect(page.getByTestId("question")).toHaveCount(2);
  const imgQuestion = page.getByTestId("question").filter({ hasText: "rasm savoli" });
  await expect(imgQuestion.getByTestId("question-text")).toContainText(
    `<img src=x onerror="window.__xss=1">`,
  );
  await expect(
    page.getByTestId("question").filter({ hasText: "skript savoli" }).getByTestId("question-text"),
  ).toContainText("<script>window.__xss=2</script>");
  await expect(imgQuestion.getByTestId("option").filter({ hasText: OPT_BOLD })).toHaveCount(1);
  await expect(imgQuestion.getByTestId("option").filter({ hasText: OPT_SVG })).toHaveCount(1);
  await expectNoInjection(page);

  // Javob berib topshiramiz (natija va izoh sahifasini ham tekshirish uchun)
  await imgQuestion.getByTestId("option").filter({ hasText: OPT_BOLD }).click();
  await page.getByTestId("exam-finish").click();
  await expect(page.getByTestId("submit-dialog")).toBeVisible();
  await page.getByTestId("submit-confirm").click();
  await expect(page.getByTestId("attempt-finished")).toBeVisible({ timeout: 30_000 });
  await expectNoInjection(page);
});

test("XSS: o'qituvchining batafsil natija sahifasida oddiy matn", async ({ page }) => {
  expect(attemptId).not.toBe("");
  failOnDialog(page);
  await login(page, s.teacher.email, s.teacher.password);
  await expect(page).toHaveURL(/\/teacher$/);
  await page.goto(`/teacher/results/${attemptId}`);
  await expect(page.getByTestId("detail-item")).toHaveCount(2);
  await expect(
    page.getByTestId("detail-question-text").filter({ hasText: "rasm savoli" }),
  ).toContainText(`<img src=x onerror="window.__xss=1">`);
  await expect(
    page.getByTestId("detail-option").filter({ hasText: OPT_BOLD }).first(),
  ).toBeVisible();
  await expectNoInjection(page);
});

/** Sahifa egasiga ochiladi, begona o'qituvchiga — "Sahifa topilmadi". */
type Target = { name: string; path: () => string; ownerSees: (page: Page) => Promise<void> };

const notFound = (page: Page) => page.getByRole("heading", { name: "Sahifa topilmadi" });

const TARGETS: Target[] = [
  {
    name: "bank",
    path: () => `/teacher/banks/${bankId}`,
    ownerSees: async (p) => {
      await expect(p.getByText(BANK_TITLE).first()).toBeVisible();
    },
  },
  {
    name: "bank tahriri",
    path: () => `/teacher/banks/${bankId}/edit`,
    ownerSees: async (p) => {
      await expect(p.getByTestId("bank-form")).toBeVisible();
    },
  },
  {
    name: "bankka import",
    path: () => `/teacher/banks/${bankId}/import`,
    ownerSees: async (p) => {
      await expect(p.getByTestId("question-file")).toBeAttached();
    },
  },
  {
    name: "savol tahriri",
    path: () => `/teacher/banks/${bankId}/questions/${questionIds[0]}`,
    ownerSees: async (p) => {
      await expect(p.locator("textarea").first()).toHaveValue(MARK_IMG);
    },
  },
  {
    name: "imtihon",
    path: () => `/teacher/exams/${examId}`,
    ownerSees: async (p) => {
      await expect(p.getByText(EXAM_TITLE).first()).toBeVisible();
    },
  },
  {
    name: "imtihon tahlili",
    path: () => `/teacher/exams/${examId}/analysis`,
    ownerSees: async (p) => {
      await expect(p.getByText(EXAM_TITLE).first()).toBeVisible();
    },
  },
  {
    name: "batafsil natija",
    path: () => `/teacher/results/${attemptId}`,
    ownerSees: async (p) => {
      await expect(p.getByTestId("detail-item")).toHaveCount(2);
    },
  },
  {
    name: "o'quvchi",
    path: () => `/teacher/students/${s.student.id}`,
    ownerSees: async (p) => {
      await expect(p.getByTestId("edit-student-form")).toBeVisible();
    },
  },
];

async function teacherPage(browser: Browser, email: string, password: string) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await login(page, email, password);
  await expect(page).toHaveURL(/\/teacher$/);
  return { ctx, page };
}

test("IDOR: begona o'qituvchi URL'dagi id bilan sahifalarni ocha olmaydi (egasi ochadi)", async ({
  browser,
}) => {
  expect(attemptId).not.toBe("");
  const owner = await teacherPage(browser, s.teacher.email, s.teacher.password);
  const other = await teacherPage(browser, intruder.email, intruder.password);

  for (const t of TARGETS) {
    await test.step(t.name, async () => {
      // Nazorat: egasi uchun sahifa ishlaydi
      await owner.page.goto(t.path());
      await t.ownerSees(owner.page);
      await expect(notFound(owner.page)).toHaveCount(0);

      // Begona o'qituvchi: "topilmadi", ma'lumot sahifaga chiqmaydi.
      // Streaming tufayli status 200 bo'lishi mumkin — mazmun tekshiriladi.
      await other.page.goto(t.path());
      await expect(notFound(other.page)).toBeVisible();
      await expect(other.page.getByText(BANK_TITLE)).toHaveCount(0);
      await expect(other.page.getByText(EXAM_TITLE)).toHaveCount(0);
      await expect(other.page.getByText(`XSS-${TAG}`)).toHaveCount(0);
      await expect(other.page.getByTestId("detail-item")).toHaveCount(0);
      await expect(other.page.getByTestId("edit-student-form")).toHaveCount(0);
    });
  }

  await owner.ctx.close();
  await other.ctx.close();
});

test("IDOR: eksport begona imtihon natijasini bermaydi", async ({ browser }) => {
  const url = `/teacher/results/export?format=csv&exam=${examId}`;
  const owner = await teacherPage(browser, s.teacher.email, s.teacher.password);
  const other = await teacherPage(browser, intruder.email, intruder.password);

  const ownerCsv = await owner.page.request.get(new URL(url, owner.page.url()).href);
  expect(ownerCsv.status()).toBe(200);
  expect(await ownerCsv.text()).toContain(student.login); // nazorat: egasida natija bor

  const otherCsv = await other.page.request.get(new URL(url, other.page.url()).href);
  const body = await otherCsv.text();
  expect(body).not.toContain(student.login);
  expect(body).not.toContain(EXAM_TITLE);
  if (otherCsv.status() === 200) {
    expect(body.trim().split("\r\n")).toHaveLength(1); // faqat sarlavha qatori
  }

  await owner.ctx.close();
  await other.ctx.close();
});
