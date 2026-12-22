import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { expect, test, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";

import { readXlsx } from "../lib/spreadsheet/xlsx";
import { adminClient, loadState, randomPassword, type E2EState } from "./support/fixture-data";
import { login } from "./support/helpers";
import { rowsPresent, seedAuthUser, seedRpc, seedWrite } from "./support/seed";

/**
 * 9-bosqich: o'qituvchi natijalar paneli va analitika (haqiqiy Supabase).
 * 30 o'quvchi (2 sinf) 5 savollik imtihonni topshirgan: javoblar oldindan belgilangan qoida bo'yicha,
 * shuning uchun statistika, saralash va savollar tahlili aniq tekshiriladi.
 *  - filtr (sinf, holat, qidiruv), saralash, sahifalash, min/max/o'rtacha;
 *  - Excel/CSV/PDF eksport — fayllar qayta o'qiladi (formula-injection himoyasi bilan);
 *  - batafsil natija, item analysis, bildirishnomalar, audit jurnali.
 */
test.describe.configure({ mode: "serial", timeout: 240_000 });

const TAG = randomUUID().slice(0, 6);
const EXAM_TITLE = `E2E natijalar ${TAG}`;
const LIMITS = [3, 10, 15, 20, 27]; // i > chegara → j-savolga to'g'ri javob
let s: E2EState;
let examId = "";
let classA = "";
let classB = "";
let firstStudent = { login: "", password: "" };
/** Shu fayl uchun ALOHIDA o'qituvchi: umumiy E2E o'qituvchisining sinflari/natijalari o'zgarmaydi
 *  (keyingi spec'lar, masalan roster, undagi sinflar sonini tekshiradi). */
const teacher = { id: "", email: "", password: "" };

test.beforeAll(async () => {
  test.setTimeout(300_000);
  s = loadState();
  const admin = adminClient();

  // O'qituvchi (email naqshi — teardown o'chiradi)
  const teacherLogin = `rest${TAG}`;
  teacher.email = `${teacherLogin}@${s.orgSlug}.edutest.local`;
  teacher.password = randomPassword();
  teacher.id = await seedAuthUser(admin, { email: teacher.email, password: teacher.password });
  await seedWrite(
    "teacher profile",
    () =>
      admin.from("profiles").insert({
        id: teacher.id,
        organization_id: s.orgId,
        login: teacherLogin,
        full_name: `Natija O'qituvchi ${TAG}`,
        must_change_password: false,
      }),
    rowsPresent(() => admin.from("profiles").select("id").eq("id", teacher.id)),
  );
  await seedWrite(
    "teacher member",
    () =>
      admin
        .from("organization_members")
        .insert({ organization_id: s.orgId, user_id: teacher.id, role: "teacher" }),
    rowsPresent(() =>
      admin.from("organization_members").select("user_id").eq("user_id", teacher.id),
    ),
  );

  // Sinflar (nomlarida boshqa spec'lar qidiradigan "e2e" so'zi yo'q)
  classA = randomUUID();
  classB = randomUUID();
  await seedWrite(
    "classes",
    () =>
      admin.from("classes").insert([
        {
          id: classA,
          organization_id: s.orgId,
          name: `N9-A-${TAG}`,
          academic_year: "2026-2027",
          teacher_id: teacher.id,
        },
        {
          id: classB,
          organization_id: s.orgId,
          name: `N9-B-${TAG}`,
          academic_year: "2026-2027",
          teacher_id: teacher.id,
        },
      ]),
    rowsPresent(() => admin.from("classes").select("id").in("id", [classA, classB]), 2),
  );

  // 30 o'quvchi (email naqshi — teardown o'chiradi). 7-o'quvchi familiyasi formula ko'rinishida.
  const students: { id: string; i: number; login: string; last: string; first: string }[] = [];
  for (let i = 1; i <= 30; i++) {
    const login = `res${TAG}.${String(i).padStart(2, "0")}`;
    const password = randomPassword();
    const id = await seedAuthUser(admin, {
      email: `${login}@${s.orgSlug}.edutest.local`,
      password,
    });
    const last = i === 7 ? "=2+3" : `Natijov${String(i).padStart(2, "0")}`;
    students.push({ id, i, login, last, first: `Ism${i}` });
    if (i === 1) firstStudent = { login, password };
  }
  const studentIds = students.map((st) => st.id);
  await seedWrite(
    "profiles",
    () =>
      admin.from("profiles").insert(
        students.map((st) => ({
          id: st.id,
          organization_id: s.orgId,
          login: st.login,
          full_name: `${st.last} ${st.first}`,
          first_name: st.first,
          last_name: st.last,
          must_change_password: false,
        })),
      ),
    rowsPresent(() => admin.from("profiles").select("id").in("id", studentIds), 30),
  );
  await seedWrite(
    "organization_members",
    () =>
      admin.from("organization_members").insert(
        studentIds.map((id) => ({
          organization_id: s.orgId,
          user_id: id,
          role: "student" as const,
        })),
      ),
    rowsPresent(
      () => admin.from("organization_members").select("user_id").in("user_id", studentIds),
      30,
    ),
  );
  await seedWrite(
    "class_students",
    () =>
      admin
        .from("class_students")
        .insert(
          students.map((st) => ({ class_id: st.i <= 15 ? classA : classB, student_id: st.id })),
        ),
    rowsPresent(
      () => admin.from("class_students").select("student_id").in("class_id", [classA, classB]),
      30,
    ),
  );

  // Bank: 5 savol, to'g'ri javob — B
  const bankId = randomUUID();
  await seedWrite(
    "bank",
    () =>
      admin.from("question_banks").insert({
        id: bankId,
        organization_id: s.orgId,
        owner_id: teacher.id,
        title: `E2E tahlil ${TAG}`,
      }),
    rowsPresent(() => admin.from("question_banks").select("id").eq("id", bankId)),
  );
  const questions = LIMITS.map((_, j) => ({
    id: randomUUID(),
    bank_id: bankId,
    text: `Tahlil savoli ${j + 1}`,
  }));
  const questionIds = questions.map((q) => q.id);
  await seedWrite(
    "questions",
    () => admin.from("questions").insert(questions),
    rowsPresent(() => admin.from("questions").select("id").in("id", questionIds), questions.length),
  );
  const options = questions.flatMap((q, j) =>
    [1, 2, 3, 4].map((p) => ({
      id: randomUUID(),
      question_id: q.id,
      position: p,
      text: `${String.fromCharCode(64 + p)}-javob ${j + 1}`,
    })),
  );
  await seedWrite(
    "question_options",
    () => admin.from("question_options").insert(options),
    rowsPresent(
      () => admin.from("question_options").select("id").in("question_id", questionIds),
      options.length,
    ),
  );
  const key = (qid: string, pos: number) =>
    options.find((o) => o.question_id === qid && o.position === pos)!;
  await seedWrite(
    "question_answer_keys",
    () =>
      admin.from("question_answer_keys").insert(
        questions.map((q, j) => ({
          question_id: q.id,
          correct_option_id: key(q.id, 2).id,
          explanation: `Izoh ${j + 1}`,
        })),
      ),
    rowsPresent(
      () => admin.from("question_answer_keys").select("question_id").in("question_id", questionIds),
      questions.length,
    ),
  );

  // Imtihon (faol), ikkala sinfga
  examId = randomUUID();
  await seedWrite(
    "exam",
    () =>
      admin.from("exams").insert({
        id: examId,
        organization_id: s.orgId,
        bank_id: bankId,
        created_by: teacher.id,
        title: EXAM_TITLE,
        status: "active",
        duration_minutes: 30,
        start_at: new Date(Date.now() - 3600_000).toISOString(),
        end_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
        question_count: 5,
        question_points: 2,
        max_attempts: 1,
        pass_percent: 60,
        result_visibility: "full",
        answers_visibility: "never",
      }),
    rowsPresent(() => admin.from("exams").select("id").eq("id", examId)),
  );
  await seedWrite(
    "exam_assignments",
    () =>
      admin.from("exam_assignments").insert([
        { exam_id: examId, class_id: classA },
        { exam_id: examId, class_id: classB },
      ]),
    rowsPresent(() => admin.from("exam_assignments").select("exam_id").eq("exam_id", examId), 2),
  );

  // Urinishlar: snapshot → javoblar (ochiq urinishga) → topshirilgan → serverda baholash
  const attempts = students.map((st) => ({
    id: randomUUID(),
    organization_id: s.orgId,
    exam_id: examId,
    student_id: st.id,
    attempt_no: 1,
    started_at: new Date(Date.now() - (10 + st.i) * 60_000).toISOString(),
    deadline_at: new Date(Date.now() + 20 * 60_000).toISOString(),
  }));
  const attemptIds = attempts.map((a) => a.id);
  await seedWrite(
    "exam_attempts",
    () => admin.from("exam_attempts").insert(attempts),
    rowsPresent(
      () => admin.from("exam_attempts").select("id").eq("exam_id", examId),
      attempts.length,
    ),
  );
  const aqs = attempts.flatMap((a) =>
    questions.map((q, j) => ({
      id: randomUUID(),
      attempt_id: a.id,
      question_id: q.id,
      position: j + 1,
      points: 2,
      time_spent_seconds: 20 + j * 10,
      snapshot: {
        text: q.text,
        type: "mcq",
        points: 2,
        options: [1, 2, 3, 4].map((p) => ({
          id: key(q.id, p).id,
          position: p,
          label: String.fromCharCode(64 + p),
          text: key(q.id, p).text,
        })),
      },
    })),
  );
  await seedWrite(
    "attempt_questions",
    () => admin.from("attempt_questions").insert(aqs),
    rowsPresent(
      () => admin.from("attempt_questions").select("id").in("attempt_id", attemptIds),
      aqs.length,
    ),
  );
  const answers = attempts.flatMap((a, idx) => {
    const i = idx + 1;
    if (i === 1) return []; // 1-o'quvchi javob bermagan
    return questions.map((q, j) => {
      const aq = aqs.find((x) => x.attempt_id === a.id && x.question_id === q.id)!;
      const pos = i > LIMITS[j]! ? 2 : i % 2 === 1 ? 1 : 3;
      return {
        attempt_id: a.id,
        attempt_question_id: aq.id,
        selected_option_id: key(q.id, pos).id,
      };
    });
  });
  await seedWrite(
    "student_answers",
    () => admin.from("student_answers").insert(answers),
    rowsPresent(
      () => admin.from("student_answers").select("id").in("attempt_id", attemptIds),
      answers.length,
    ),
  );
  // PATCH — fetch qatlami tarmoq xatosida o'zi qayta urinadi (qiymatni o'rnatadi, takror xavfsiz)
  await admin
    .from("exam_attempts")
    .update({ status: "submitted", submitted_at: new Date().toISOString() })
    .in("id", attemptIds)
    .throwOnError();
  for (const a of attempts) {
    // grade_attempt idempotent: qayta chaqirilsa mavjud natijani qaytaradi
    await seedRpc(`grade ${a.id}`, () => admin.rpc("grade_attempt", { p_attempt_id: a.id }));
  }
});

async function asTeacher(page: Page) {
  await login(page, teacher.email, teacher.password);
  await expect(page).toHaveURL(/\/teacher$/);
}

const rows = (page: Page) => page.getByTestId("result-row");

test("30 natija: statistika, sahifalash va saralash", async ({ page }) => {
  await asTeacher(page);
  await page.goto(`/teacher/results?exam=${examId}`);
  await expect(page.getByTestId("stat-count-value")).toHaveText("30");
  await expect(page.getByTestId("stat-avg-value")).toHaveText("5");
  await expect(page.getByTestId("stat-min-value")).toHaveText("0");
  await expect(page.getByTestId("stat-max-value")).toHaveText("10");
  await expect(page.getByTestId("stat-passed-value")).toHaveText("15");
  await expect(rows(page)).toHaveCount(20);
  await expect(page.getByTestId("pagination-summary")).toHaveText("1–20 / jami 30");

  // Saralash: foiz bo'yicha kamayish, keyin o'sish
  await page.getByTestId("sort-percent").click();
  await expect(page).toHaveURL(/sort=percent&dir=desc/);
  await expect(rows(page).first().getByTestId("result-percent")).toHaveText("100.0%");
  await page.getByTestId("sort-percent").click();
  await expect(page).toHaveURL(/sort=percent&dir=asc/);
  await expect(rows(page).first().getByTestId("result-percent")).toHaveText("0.0%");
  const percents = (await rows(page).getByTestId("result-percent").allTextContents()).map((t) =>
    parseFloat(t),
  );
  expect(percents).toEqual([...percents].sort((a, b) => a - b));

  // 2-sahifa: 21..30
  await page.getByRole("link", { name: "Keyingi" }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(rows(page)).toHaveCount(10);
  await expect(rows(page).first().getByTestId("result-n")).toHaveText("21");
  await expect(rows(page).last().getByTestId("result-percent")).toHaveText("100.0%");

  // Familiya bo'yicha A→Z (formula ko'rinishidagi "=2+3" ham oddiy matn sifatida)
  await page.goto(`/teacher/results?exam=${examId}&sort=student&dir=asc`);
  await expect(rows(page).nth(0).getByTestId("result-last-name")).toHaveText("=2+3");
  await expect(rows(page).nth(1).getByTestId("result-last-name")).toHaveText("Natijov01");
});

test("filtrlar: sinf, holat, qidiruv (forma orqali)", async ({ page }) => {
  await asTeacher(page);
  await page.goto(`/teacher/results?exam=${examId}`);
  await page.locator("#results-class").selectOption(classA);
  await page.locator("#results-status").selectOption("passed");
  await page.getByTestId("results-apply").click();
  await expect(page).toHaveURL(
    new RegExp(`class=${classA}.*status=passed|status=passed.*class=${classA}`),
  );
  // 9-A: 1..15 → o'tganlar (≥3 to'g'ri) faqat 16+ → 0; B sinf bilan tekshiramiz
  await expect(page.getByTestId("stat-count-value")).toHaveText("0");
  await page.locator("#results-class").selectOption(classB);
  await page.getByTestId("results-apply").click();
  await expect(page).toHaveURL(new RegExp(`class=${classB}`));
  await expect(page.getByTestId("stat-count-value")).toHaveText("15");
  await expect(rows(page)).toHaveCount(15);
  for (const cls of await rows(page).getByTestId("result-class").allTextContents()) {
    expect(cls).toBe(`N9-B-${TAG}`);
  }

  // "Tozalash": sahifa yangilanishini kutamiz — forma ham tozalanishi kerak (eski sinf/holat qolmaydi)
  await page.getByTestId("results-reset").click();
  await expect(page).toHaveURL(/\/teacher\/results$/);
  await expect(page.locator("#results-class")).toHaveValue("");
  await expect(page.locator("#results-status")).toHaveValue("all");
  await expect(page.locator("#results-exam")).toHaveValue("");

  await page.locator("#results-exam").selectOption(examId);
  await page.locator("#results-q").fill("natijov07");
  await page.getByTestId("results-apply").click();
  await expect(page).toHaveURL(/q=natijov07/);
  expect(page.url()).not.toMatch(/class=[0-9a-f]/); // sinf filtri tozalangan (bo'sh qiymat)
  expect(page.url()).not.toContain("status=passed");
  await expect(rows(page)).toHaveCount(0);
  await page.locator("#results-q").fill("NATIJOV08");
  await page.getByTestId("results-apply").click();
  await expect(page).toHaveURL(/q=NATIJOV08/);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first().getByTestId("result-first-name")).toHaveText("Ism8");
});

test("eksport: Excel, CSV va PDF ochiladi; formula-injection himoyalangan", async ({ page }) => {
  await asTeacher(page);
  await page.goto(`/teacher/results?exam=${examId}&sort=student&dir=asc`);

  const [xlsx] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("export-xlsx").click(),
  ]);
  expect(xlsx.suggestedFilename()).toMatch(/^natijalar-\d{12}\.xlsx$/);
  const table = await readXlsx(readFileSync(await xlsx.path()));
  expect(table[0]?.slice(0, 6)).toEqual(["№", "Familiya", "Ism", "Login", "Sinf", "Imtihon"]);
  expect(table).toHaveLength(31);
  expect(table[1]?.[1]).toBe("'=2+3"); // formula emas, matn
  expect(table[2]?.[1]).toBe("Natijov01");
  expect(table.slice(1).every((r) => r[5] === EXAM_TITLE)).toBe(true);

  const csvRes = await page.request.get(
    `/teacher/results/export?format=csv&exam=${examId}&class=${classA}`,
  );
  expect(csvRes.status()).toBe(200);
  expect(csvRes.headers()["content-type"]).toContain("text/csv");
  const csv = await csvRes.text();
  expect(csv.charCodeAt(0)).toBe(0xfeff);
  const lines = csv.trim().split("\r\n");
  expect(lines).toHaveLength(16); // sarlavha + 9-A ning 15 o'quvchisi
  expect(lines.some((l) => l.includes(",'=2+3,"))).toBe(true);
  expect(lines.some((l) => /(^|,)=2\+3/.test(l))).toBe(false);

  const [pdf] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("export-pdf").click(),
  ]);
  const bytes = readFileSync(await pdf.path());
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  const doc = await PDFDocument.load(bytes);
  expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
  expect(doc.getTitle()).toBe("Natijalar hisoboti");
});

test("batafsil natija: har savol — o'quvchi javobi, to'g'ri javob, natija, vaqt", async ({
  page,
}) => {
  await asTeacher(page);
  await page.goto(`/teacher/results?exam=${examId}&sort=percent&dir=desc`);
  await rows(page).first().getByTestId("result-open").click();
  await expect(page).toHaveURL(/\/teacher\/results\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId("detail-score")).toContainText("10 / 10");
  const items = page.getByTestId("detail-item");
  await expect(items).toHaveCount(5);
  for (let k = 0; k < 5; k++) {
    await expect(items.nth(k)).toHaveAttribute("data-state", "correct");
    await expect(items.nth(k).getByTestId("detail-correct-answer")).toContainText("B)");
    await expect(items.nth(k).getByTestId("detail-student-answer")).toContainText("B)");
    await expect(items.nth(k).getByTestId("detail-question-time")).not.toHaveText("—");
  }
});

test("savollar tahlili: qiyinlik, diskriminatsiya, belgilar", async ({ page }) => {
  await asTeacher(page);
  await page.goto(`/teacher/exams/${examId}/analysis`);
  await expect(page.getByTestId("analysis-attempts-value")).toHaveText("30");
  const items = page.getByTestId("analysis-item");
  await expect(items).toHaveCount(5);
  // Eng qiyin birinchi: 5-savol p = 0.10 → "juda qiyin"
  await expect(items.first().getByTestId("analysis-text")).toHaveText("Tahlil savoli 5");
  await expect(items.first().getByTestId("analysis-p")).toHaveText("0.10");
  await expect(items.first()).toHaveAttribute("data-flags", /very_hard/);
  // 2-savol: p = 0.67, D = 1.00 — yaxshi savol
  const q2 = items.filter({ has: page.getByText("Tahlil savoli 2", { exact: true }) });
  await expect(q2.getByTestId("analysis-p")).toHaveText("0.67");
  await expect(q2.getByTestId("analysis-d")).toHaveText("1.00");
  // 1-savol: p = 0.90, D-varianti hech kim tanlamagan — ishlamaydigan variant
  const q1 = items.filter({ has: page.getByText("Tahlil savoli 1", { exact: true }) });
  await expect(q1.getByTestId("analysis-p")).toHaveText("0.90");
  await expect(q1).toHaveAttribute("data-flags", /non_functional/);
  await expect(page.getByTestId("analysis-chart")).toBeVisible();
});

test("bildirishnoma: imtihon yakunlanganda o'qituvchiga, eslatma — o'quvchiga", async ({
  page,
  browser,
}) => {
  const admin = adminClient();
  await admin
    .from("exams")
    .update({ status: "completed", end_at: new Date().toISOString() })
    .eq("id", examId)
    .throwOnError();

  await asTeacher(page);
  await expect(page.getByTestId("notifications-count")).toBeVisible();
  await page.getByTestId("notifications-button").click();
  const item = page.getByTestId("notification-item").filter({ hasText: EXAM_TITLE });
  await expect(item).toHaveAttribute("data-type", "exam_completed");
  await expect(item).toHaveAttribute("data-read", "false");
  await item.getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/teacher/results\\?exam=${examId}$`));

  // O'quvchi: 30 daqiqadan keyin boshlanadigan imtihon → cron (sync) eslatma yuboradi
  const soonId = randomUUID();
  const { data: bank } = await admin.from("exams").select("bank_id").eq("id", examId).single();
  await seedWrite(
    "eslatma imtihoni",
    () =>
      admin.from("exams").insert({
        id: soonId,
        organization_id: s.orgId,
        bank_id: bank!.bank_id,
        created_by: teacher.id,
        title: `E2E eslatma ${TAG}`,
        status: "scheduled",
        duration_minutes: 30,
        start_at: new Date(Date.now() + 30 * 60_000).toISOString(),
        end_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
        question_count: 5,
        question_points: 2,
        max_attempts: 1,
        pass_percent: 60,
      }),
    rowsPresent(() => admin.from("exams").select("id").eq("id", soonId)),
  );
  await seedWrite(
    "eslatma biriktirish",
    () => admin.from("exam_assignments").insert({ exam_id: soonId, class_id: classA }),
    rowsPresent(() => admin.from("exam_assignments").select("exam_id").eq("exam_id", soonId)),
  );
  // sync_exam_statuses idempotent (eslatma dedupe_key bilan bir marta)
  await seedRpc("sync_exam_statuses", () => admin.rpc("sync_exam_statuses"));

  const ctx = await browser.newContext();
  const sp = await ctx.newPage();
  await login(sp, firstStudent.login, firstStudent.password, s.orgSlug);
  await expect(sp).toHaveURL(/\/student$/);
  await sp.getByTestId("notifications-button").click();
  const reminder = sp.getByTestId("notification-item").filter({ hasText: `E2E eslatma ${TAG}` });
  await expect(reminder).toHaveAttribute("data-type", "exam_reminder");
  await expect(reminder).toContainText("Toshkent vaqti");
  await sp.getByTestId("notifications-mark-all").click();
  await expect(sp.getByTestId("notifications-count")).toHaveCount(0);
  // O'quvchi o'qituvchi natijalariga kira olmaydi, eksport ham yopiq
  await sp.goto("/teacher/results");
  await expect(sp).not.toHaveURL(/\/teacher\/results/);
  const denied = await sp.request.get(
    new URL(`/teacher/results/export?format=csv&exam=${examId}`, sp.url()).href,
    {
      maxRedirects: 0,
    },
  );
  expect([401, 403, 307, 308]).toContain(denied.status());
  expect(await denied.text()).not.toContain("Natijov");
  await ctx.close();
});

test("natijani ko'rish va eksport audit jurnalida", async () => {
  const admin = adminClient();
  await expect
    .poll(
      async () => {
        const { data } = await admin
          .from("audit_logs")
          .select("action")
          .eq("actor_id", teacher.id)
          .in("action", [
            "results.view",
            "results.export",
            "results.view_attempt",
            "results.item_analysis",
          ]);
        return [...new Set((data ?? []).map((r) => r.action))].sort();
      },
      { timeout: 30_000 },
    )
    .toEqual(["results.export", "results.item_analysis", "results.view", "results.view_attempt"]);
  const { data: exports } = await admin
    .from("audit_logs")
    .select("metadata")
    .eq("actor_id", teacher.id)
    .eq("action", "results.export");
  const formats = new Set((exports ?? []).map((e) => (e.metadata as { format?: string }).format));
  expect([...formats].sort()).toEqual(["csv", "pdf", "xlsx"]);
});
