import { randomUUID } from "node:crypto";

import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";

import type { Database } from "../lib/supabase/database.types";
import { isoToTashkentInput } from "../lib/time";
import { adminClient, loadState, type E2EState } from "./support/fixture-data";
import { login } from "./support/helpers";

/**
 * 6-bosqich: imtihon yaratish va random generator.
 *  - yaratish: bankda savol yetmasa bloklanadi, umumiy ball, takrorlanish bahosi, sinfga biriktirish;
 *  - e'lon qilish → vaqt bo'yicha darhol "Faol"; faol imtihonda muhim sozlamalar qulflangan;
 *  - generator HAQIQIY Supabase'da: bir o'quvchidan 2 ta parallel so'rov → bitta urinish, bir xil variant;
 *  - nusxa ko'chirish va qoralamani o'chirish; o'quvchi o'qituvchi sahifalariga kira olmaydi; audit.
 */
test.describe.configure({ mode: "serial", timeout: 300_000 });

const BANK_TITLE = "E2E imtihon banki";
const EXAM_TITLE = "E2E nazorat ishi";
const RENAMED = "E2E nazorat ishi (yangilangan)";
let s: E2EState;
let examId = "";
let examUrl = "";

test.beforeAll(async () => {
  s = loadState();
  // 30 savollik bank (ma'lumot tayyorlash; imtihon UI orqali yaratiladi)
  const admin = adminClient();
  const bankId = randomUUID();
  const { error: bErr } = await admin
    .from("question_banks")
    .insert({ id: bankId, organization_id: s.orgId, owner_id: s.teacher.id, title: BANK_TITLE });
  if (bErr) throw new Error(`bank: ${bErr.message}`);
  const questions = Array.from({ length: 30 }, (_, i) => ({
    id: randomUUID(),
    bank_id: bankId,
    text: `${i + 1}-savol: ${i + 2} + ${i + 3} = ?`,
  }));
  const { error: qErr } = await admin.from("questions").insert(questions);
  if (qErr) throw new Error(`questions: ${qErr.message}`);
  const options = questions.flatMap((q, i) =>
    [0, 1, 2, 3].map((k) => ({
      id: randomUUID(),
      question_id: q.id,
      position: k + 1,
      text: String(2 * i + 5 + k - 1),
    })),
  );
  const { error: oErr } = await admin.from("question_options").insert(options);
  if (oErr) throw new Error(`options: ${oErr.message}`);
  const keys = questions.map((q) => ({
    question_id: q.id,
    correct_option_id: options.find((o) => o.question_id === q.id && o.position === 2)!.id,
  }));
  const { error: kErr } = await admin.from("question_answer_keys").insert(keys);
  if (kErr) throw new Error(`keys: ${kErr.message}`);
});

async function asTeacher(page: Page) {
  await login(page, s.teacher.email, s.teacher.password);
  await expect(page).toHaveURL(/\/teacher$/);
}

/** Forma React ishga tushgunicha bloklangan — tayyor bo'lishini kutamiz. */
async function ready(page: Page, testId: string) {
  await expect(page.getByTestId(testId)).toHaveAttribute("data-ready", "true");
}

const countField = (page: Page) =>
  page.getByLabel("Savollar soni (har o'quvchiga)", { exact: true });

test("imtihon yaratiladi: savol yetmasa bloklanadi, umumiy ball, takrorlanish bahosi, sinfga biriktirish", async ({
  page,
}) => {
  await asTeacher(page);
  await page.goto("/teacher/exams");
  await page.getByTestId("exam-new").click();
  await expect(page).toHaveURL(/\/teacher\/exams\/new$/);
  await ready(page, "exam-form");

  await page.getByLabel("Imtihon nomi", { exact: true }).fill(EXAM_TITLE);
  await page
    .getByLabel("Savollar banki", { exact: true })
    .selectOption({ label: `${BANK_TITLE} (30 ta savol)` });
  await countField(page).fill("40");
  await expect(page.getByText("Bankda 30 ta savol bor, 40 talab qilinmoqda")).toBeVisible();
  await expect(page.getByTestId("exam-submit")).toBeDisabled();

  await countField(page).fill("10");
  await page.getByLabel("Har savol bali", { exact: true }).fill("2");
  await expect(page.getByTestId("exam-total")).toHaveValue("20");
  await page.getByLabel("Davomiylik (daqiqa)", { exact: true }).fill("30");
  await page.getByLabel(/^Boshlanish vaqti/).fill(isoToTashkentInput(Date.now() - 5 * 60_000));
  await page.getByLabel(/^Tugash vaqti/).fill(isoToTashkentInput(Date.now() + 3 * 60 * 60_000));

  await page.getByLabel("E2E-A (3 o'quvchi)", { exact: true }).check();
  await expect(page.getByTestId("exam-assigned-total")).toHaveText("Jami 3 ta o'quvchi");
  // 3 × 10 = 30 ≤ 30 — takrorlanish yo'q
  await expect(page.getByTestId("exam-estimate-level")).toHaveText("Takrorlanish yo'q");
  // 3 × 20 = 60 > 30 — takrorlanish muqarrar (20²/30 ≈ 13 ta umumiy savol, 67%)
  await countField(page).fill("20");
  await expect(page.getByTestId("exam-estimate")).toContainText("Takrorlanish muqarrar");
  await expect(page.getByTestId("exam-estimate-level")).toHaveText("Yuqori daraja");
  await countField(page).fill("10");

  await page.getByTestId("exam-submit").click();
  await expect(page).toHaveURL(/\/teacher\/exams\/[0-9a-f-]{36}\?saved=created$/);
  examUrl = new URL(page.url()).pathname;
  examId = examUrl.split("/").pop()!;
  await expect(page.getByTestId("exam-status")).toHaveText("Qoralama");
  await expect(page.getByTestId("exam-points")).toHaveText("10 × 2 = 20 ball");
  await expect(page.getByTestId("exam-assigned-count")).toHaveText("Jami 3 ta o'quvchi");
  await expect(page.getByTestId("exam-stats-empty")).toBeVisible();
});

test("e'lon qilish: boshlanish vaqti o'tgan — holat darhol 'Faol'; ro'yxatda faol filtri", async ({
  page,
}) => {
  await asTeacher(page);
  await page.goto(examUrl);
  await ready(page, "exam-actions");
  await page.getByTestId("exam-publish").click();
  await page.getByTestId("exam-publish-confirm").click();
  await expect(page).toHaveURL(/saved=published$/);
  await expect(page.getByTestId("exam-status")).toHaveText("Faol");
  // Faol imtihonni o'chirib bo'lmaydi — tugma yo'q
  await expect(page.getByTestId("exam-delete")).toHaveCount(0);

  await page.goto("/teacher/exams?status=active");
  await expect(page.getByTestId("exam-row").filter({ hasText: EXAM_TITLE })).toHaveCount(1);
  await page.goto("/teacher/exams?status=draft");
  await expect(page.getByTestId("exam-row").filter({ hasText: EXAM_TITLE })).toHaveCount(0);
});

test("faol imtihon: muhim sozlamalar qulflangan, nomni o'zgartirish mumkin", async ({ page }) => {
  await asTeacher(page);
  await page.goto(`${examUrl}/edit`);
  await ready(page, "exam-form");
  await expect(page.getByTestId("exam-locked")).toBeVisible();
  await expect(countField(page)).toBeDisabled();
  await expect(page.getByLabel("Har savol bali", { exact: true })).toBeDisabled();
  await expect(page.getByLabel("Davomiylik (daqiqa)", { exact: true })).toBeDisabled();
  await expect(page.getByLabel("E2E-A (3 o'quvchi)", { exact: true })).toBeDisabled();

  await page.getByLabel("Imtihon nomi", { exact: true }).fill(RENAMED);
  await page.getByTestId("exam-submit").click();
  await expect(page).toHaveURL(/saved=saved$/);
  await expect(page.getByTestId("exam-title")).toHaveText(RENAMED);
  await expect(page.getByTestId("exam-points")).toHaveText("10 × 2 = 20 ball");
});

test("generator (haqiqiy Supabase): bir o'quvchidan 2 ta PARALLEL so'rov → bitta urinish, bir xil variant", async () => {
  const sb = createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );
  const { error: signErr } = await sb.auth.signInWithPassword({
    email: s.student.email,
    password: s.student.password,
  });
  expect(signErr).toBeNull();

  type Res = { attemptId: string; attemptNo: number; created: boolean };
  const [a, b] = await Promise.all([
    sb.rpc("start_exam_attempt", { p_exam: examId }),
    sb.rpc("start_exam_attempt", { p_exam: examId }),
  ]);
  expect(a.error).toBeNull();
  expect(b.error).toBeNull();
  const ra = a.data as unknown as Res;
  const rb = b.data as unknown as Res;
  expect(ra.attemptId).toBe(rb.attemptId);
  expect([ra.created, rb.created].sort()).toEqual([false, true]);

  // Determinizm: qayta so'rov — o'sha urinish, yangi variant yo'q
  const c = await sb.rpc("start_exam_attempt", { p_exam: examId });
  expect((c.data as unknown as Res).attemptId).toBe(ra.attemptId);
  expect((c.data as unknown as Res).created).toBe(false);

  // O'quvchi o'z variantini ko'radi: 10 ta takrorsiz savol, to'g'ri javobsiz
  const { data: aq, error: aqErr } = await sb
    .from("attempt_questions")
    .select("question_id, position, snapshot")
    .eq("attempt_id", ra.attemptId)
    .order("position");
  expect(aqErr).toBeNull();
  expect(aq).toHaveLength(10);
  expect(new Set(aq!.map((r) => r.question_id)).size).toBe(10);
  for (const r of aq!) {
    const opts = (r.snapshot as { options: { label: string }[] }).options;
    expect(opts.map((o) => o.label)).toEqual(["A", "B", "C", "D"]);
  }
  expect(JSON.stringify(aq)).not.toMatch(/correct|answer_key|is_correct/i);
  const { data: keys } = await sb.from("question_answer_keys").select("question_id");
  expect(keys ?? []).toHaveLength(0);
  await sb.auth.signOut();

  // Bazada aynan bitta urinish
  const admin = adminClient();
  const { count } = await admin
    .from("exam_attempts")
    .select("id", { count: "exact", head: true })
    .eq("exam_id", examId)
    .eq("student_id", s.student.id);
  expect(count).toBe(1);
});

test("taqsimot statistikasi o'qituvchiga, imtihon o'quvchi dashboardida 'Boshlash' bilan", async ({
  page,
  browser,
}) => {
  await asTeacher(page);
  await page.goto(examUrl);
  const stats = page.getByTestId("exam-stats");
  await expect(stats).toContainText("Urinishlar");
  await expect(stats).toContainText("10 / 30");
  await expect(stats).toContainText("1 – 1");

  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await login(p, s.student.login, s.student.password, s.orgSlug);
  await expect(p).toHaveURL(/\/student$/);
  const card = p.getByTestId("exam-card").filter({ hasText: RENAMED });
  await expect(card).toHaveCount(1);
  await expect(card.getByTestId("exam-start")).toBeVisible();
  await ctx.close();
});

test("nusxa ko'chirish (qoralama, vaqtsiz) va qoralamani o'chirish", async ({ page }) => {
  await asTeacher(page);
  await page.goto(examUrl);
  await ready(page, "exam-actions");
  await page.getByTestId("exam-copy").click();
  await expect(page).toHaveURL(/\/teacher\/exams\/[0-9a-f-]{36}\?saved=copied$/);
  expect(new URL(page.url()).pathname).not.toBe(examUrl);
  await expect(page.getByTestId("exam-title")).toHaveText(`${RENAMED} (nusxa)`);
  await expect(page.getByTestId("exam-status")).toHaveText("Qoralama");
  await expect(page.getByTestId("exam-window")).toHaveText("Vaqt belgilanmagan");
  await expect(page.getByTestId("exam-assigned-count")).toHaveText("Jami 3 ta o'quvchi");

  await ready(page, "exam-actions");
  await page.getByTestId("exam-delete").click();
  await page.getByTestId("exam-delete-confirm").click();
  await expect(page).toHaveURL(/\/teacher\/exams\?saved=deleted$/);
  await expect(page.getByTestId("exams-saved")).toBeVisible();
  await expect(page.getByTestId("exam-row").filter({ hasText: "(nusxa)" })).toHaveCount(0);
  await expect(page.getByTestId("exam-row").filter({ hasText: RENAMED })).toHaveCount(1);
});

test("o'quvchi imtihon boshqaruviga kira olmaydi; amallar audit logda", async ({ browser }) => {
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await login(p, s.student.login, s.student.password, s.orgSlug);
  await expect(p).toHaveURL(/\/student$/);
  await p.goto("/teacher/exams");
  await expect(p).toHaveURL(/\/student$/);
  await p.goto(`${examUrl}/edit`);
  await expect(p).toHaveURL(/\/student$/);
  await ctx.close();

  const admin = adminClient();
  const { data, error } = await admin
    .from("audit_logs")
    .select("action, metadata")
    .eq("organization_id", s.orgId)
    .eq("status", "success")
    .like("action", "exam.%");
  expect(error).toBeNull();
  const actions = new Set((data ?? []).map((r) => r.action));
  for (const a of ["exam.save", "exam.status", "exam.copy", "exam.delete"])
    expect(actions.has(a), `audit: ${a}`).toBe(true);
  expect(JSON.stringify(data)).not.toMatch(/correct/i);
});
