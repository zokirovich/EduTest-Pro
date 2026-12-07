import { readFileSync, writeFileSync } from "node:fs";

import { expect, test, type Browser } from "@playwright/test";

import { readXlsx, writeXlsx } from "../lib/spreadsheet/xlsx";
import { adminClient, loadState, type E2EState } from "./support/fixture-data";
import { login } from "./support/helpers";

/**
 * 4-bosqich: sinflar va o'quvchilarni boshqarish.
 *  - egasi (owner) sinf yaratadi / tahrirlaydi / qidiradi / o'chiradi; o'qituvchi sinf yarata olmaydi;
 *  - o'qituvchi yangi o'quvchi yaratadi (login real vaqtda tekshiriladi), o'quvchi vaqtinchalik parol bilan kiradi;
 *  - 30 ta o'quvchi Excel'dan import qilinadi, xatoli qatorlar (takroriy/band login, bo'sh maydon,
 *    noto'g'ri sinf) alohida ko'rsatiladi, login/parollar Excel'da yuklab olinadi;
 *  - faolsizlantirish, soft delete, eksportda formula-injection himoyasi, audit log.
 */
// Uzoq ishga tushirishning oxirida dev server sekinlashadi (kompilyatsiya 10–20 s) — yetarli vaqt
test.describe.configure({ mode: "serial", timeout: 300_000 });

let s: E2EState;
test.beforeAll(() => {
  s = loadState();
});

/** Import qilingan o'quvchilar (login → parol), keyingi testlar uchun. */
const imported = new Map<string, string>();

async function expectStudentCanLogin(browser: Browser, loginName: string, password: string) {
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await login(p, loginName, password, s.orgSlug);
  await expect(p).toHaveURL(/\/change-password$/);
  await ctx.close();
}

test("egasi sinf yaratadi, takroriy nomni rad etadi, tahrirlaydi, qidiradi va bo'sh sinfni o'chiradi", async ({
  page,
}) => {
  await login(page, s.owner.email, s.owner.password);
  await expect(page).toHaveURL(/\/teacher$/);

  await page.goto("/teacher/classes");
  await page.getByTestId("class-new").click();
  await expect(page).toHaveURL(/\/teacher\/classes\/new$/);

  // Takroriy nom (shu o'quv yilida E2E-A bor) — maydon xatosi
  await page.getByLabel("Sinf nomi").fill("e2e-a");
  await page.getByLabel("O'quv yili").fill("2026-2027");
  await page.getByTestId("class-submit").click();
  await expect(
    page.getByText("Bu nomli sinf shu o'quv yilida allaqachon bor").first(),
  ).toBeVisible();

  await page.getByLabel("Sinf nomi").fill("E2E-B");
  await page.getByLabel("Sinf rahbari").selectOption({ label: s.teacher.fullName });
  await page.getByTestId("class-submit").click();
  await expect(page).toHaveURL(/\/teacher\/classes\?saved=created$/);
  await expect(page.getByTestId("class-saved")).toBeVisible();
  const row = page.getByTestId("class-row").filter({ hasText: "E2E-B" });
  await expect(row).toBeVisible();
  await expect(row).toContainText(s.teacher.fullName);

  // Qidiruv (server-side)
  await page.getByPlaceholder("Sinf nomi yoki o'quv yili…").fill("e2e-b");
  await page.getByRole("button", { name: "Qidirish" }).click();
  await expect(page).toHaveURL(/q=e2e-b/);
  await expect(page.getByTestId("class-row")).toHaveCount(1);

  // Tahrirlash
  await row.getByRole("link", { name: /Tahrirlash/ }).click();
  await page.getByLabel("Sinf nomi").fill("E2E-B2");
  await page.getByTestId("class-submit").click();
  await expect(page).toHaveURL(/saved=updated/);
  await expect(page.getByTestId("class-row").filter({ hasText: "E2E-B2" })).toBeVisible();

  // Bo'sh sinfni o'chirish (ikki bosqichli tasdiq)
  await page
    .getByTestId("class-row")
    .filter({ hasText: "E2E-B2" })
    .getByRole("link", { name: /Tahrirlash/ })
    .click();
  await page.getByTestId("class-delete").click();
  await page.getByTestId("class-delete-confirm").click();
  await expect(page).toHaveURL(/saved=deleted/);
  await expect(page.getByTestId("class-row").filter({ hasText: "E2E-B2" })).toHaveCount(0);
});

test("o'quvchisi bor sinfni o'chirib bo'lmaydi; oddiy o'qituvchi sinf yarata olmaydi", async ({
  page,
  browser,
}) => {
  await login(page, s.owner.email, s.owner.password);
  await expect(page).toHaveURL(/\/teacher$/);
  await page.goto(`/teacher/classes/${s.classId}`);
  await page.getByTestId("class-delete").click();
  await page.getByTestId("class-delete-confirm").click();
  await expect(page.getByTestId("class-delete-error")).toContainText("ta o'quvchi bor");
  await expect(page).toHaveURL(new RegExp(`/teacher/classes/${s.classId}$`));

  const ctx = await browser.newContext();
  const t = await ctx.newPage();
  await login(t, s.teacher.email, s.teacher.password);
  await expect(t).toHaveURL(/\/teacher$/);
  await t.goto("/teacher/classes");
  await expect(t.getByTestId("class-row")).toHaveCount(1);
  await expect(t.getByTestId("class-new")).toHaveCount(0);
  await t.goto("/teacher/classes/new");
  await expect(t).toHaveURL(/\/teacher$/); // server rolni tekshirib qaytaradi
  await ctx.close();
});

test("o'qituvchi yangi o'quvchi yaratadi: login real vaqtda tekshiriladi, o'quvchi vaqtinchalik parol bilan kiradi", async ({
  page,
  browser,
}) => {
  await login(page, s.teacher.email, s.teacher.password);
  await expect(page).toHaveURL(/\/teacher$/);
  await page.goto("/teacher/students");
  await page.getByTestId("student-new").click();
  await expect(page).toHaveURL(/\/teacher\/students\/new/);

  const status = page.getByTestId("login-status");
  await page.getByLabel("Login").fill(s.student.login.toUpperCase());
  await expect(status).toHaveAttribute("data-status", "taken");
  await expect(status).toContainText("band");

  await page.getByLabel("Login").fill("e2e.yangi");
  await expect(status).toHaveAttribute("data-status", "available");

  await page.getByLabel("Familiya").fill("Yangiyev");
  await page.getByLabel("Ism", { exact: true }).fill("Sardor");
  // O'qituvchining bitta sinfi bo'lgani uchun u avtomatik tanlangan
  await expect(page.getByLabel("Sinf")).toHaveValue(s.classId);
  await page.getByTestId("student-submit").click();

  const box = page.getByTestId("created-student");
  await expect(box).toBeVisible();
  await expect(box).toContainText("Yangiyev Sardor");
  const text = (await box.locator("pre").textContent()) ?? "";
  expect(text).toContain(`Maktab kodi: ${s.orgSlug}`);
  expect(text).toContain("Login: e2e.yangi");
  const password = text
    .split("\n")
    .find((l) => l.startsWith("Parol:"))
    ?.replace("Parol:", "")
    .trim();
  expect(password).toMatch(/^[A-Za-z0-9]{10}$/);

  await expectStudentCanLogin(browser, "e2e.yangi", password!);

  // Ro'yxatda ko'rinadi
  await page.goto("/teacher/students?q=e2e.yangi");
  await expect(page.getByTestId("student-row")).toHaveCount(1);
  await expect(page.getByTestId("student-row")).toContainText("Yangiyev Sardor");
});

test("30 ta o'quvchi Excel'dan import qilinadi; xatoli qatorlar alohida ko'rsatiladi; login/parollar Excel'da yuklanadi", async ({
  page,
  browser,
}, testInfo) => {
  // 30 ta auth hisobi + qayta urinishlar: sekin/beqaror internetda import 1–3 daqiqa davom etishi mumkin
  test.setTimeout(420_000);
  const firstNames = ["Ali", "Vali", "G'ani", "Madina", "O'g'iloy"];
  const valid = Array.from({ length: 30 }, (_, i) => [
    "Importov",
    firstNames[i % firstNames.length]!,
    `import.${String(i + 1).padStart(2, "0")}`,
    "E2E-A",
  ]);
  const bad = [
    ["Takror", "Birinchi", "dup.login", "E2E-A"], // takroriy (faylda)
    ["Takror", "Ikkinchi", "DUP.LOGIN", "e2e a"], // takroriy (katta harf bilan)
    ["Band", "Login", s.student.login, "E2E-A"], // bazada band
    ["Ismsiz", "", "no.name", "E2E-A"], // bo'sh ism
    ["Sinfsiz", "Ali", "bad.class", "9-Z"], // sinf topilmadi
  ];
  const file = testInfo.outputPath("oquvchilar-30.xlsx");
  const bytes = await writeXlsx([
    {
      name: "O'quvchilar",
      header: true,
      rows: [["Familiya", "Ism", "Login", "Sinf"], ...valid, ...bad],
    },
  ]);
  writeFileSync(file, bytes);

  await login(page, s.teacher.email, s.teacher.password);
  await expect(page).toHaveURL(/\/teacher$/);
  await page.goto("/teacher/students/import");

  // Shablon yuklab olinadi va to'g'ri Excel fayl
  const [tpl] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("template-xlsx").click(),
  ]);
  const tplRows = await readXlsx(readFileSync(await tpl.path()));
  expect(tplRows[0]).toEqual(["Familiya", "Ism", "Login", "Sinf"]);

  await page.getByTestId("import-file").setInputFiles(file);
  await page.getByTestId("import-check").click();

  const preview = page.getByTestId("import-preview");
  await expect(preview).toBeVisible();
  await expect(page.getByTestId("import-valid-count")).toHaveText("30");
  await expect(page.getByTestId("import-error-count")).toHaveText("5");
  const errors = page.getByTestId("import-errors");
  await expect(errors).toContainText("takrorlangan");
  await expect(errors).toContainText(`"${s.student.login}" logini band`);
  await expect(errors).toContainText("Ism bo'sh");
  await expect(errors).toContainText('"9-Z" sinfi topilmadi');
  await expect(page.getByTestId("import-valid").locator("tbody tr")).toHaveCount(30);

  await page.getByTestId("import-confirm").click();
  const done = page.getByTestId("import-done");
  const commitError = page.getByTestId("import-commit-error");
  // Natija yoki xato — qaysi biri birinchi chiqsa; xato bo'lsa matni bilan darhol yiqiladi
  await expect(done.or(commitError)).toBeVisible({ timeout: 240_000 });
  if (await commitError.isVisible())
    throw new Error(`Import xatosi: ${await commitError.innerText()}`);
  await expect(done).toContainText("30 ta o'quvchi qo'shildi");
  await expect(page.getByTestId("import-credentials").locator("tbody tr")).toHaveCount(30);

  // Login/parollar Excel fayli
  const [dl] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("import-download").click(),
  ]);
  expect(dl.suggestedFilename()).toMatch(/^login-parollar-.*\.xlsx$/);
  const rows = await readXlsx(readFileSync(await dl.path()));
  expect(rows[0]).toEqual([
    "№",
    "Familiya",
    "Ism",
    "Sinf",
    "Maktab kodi",
    "Login",
    "Vaqtinchalik parol",
  ]);
  expect(rows).toHaveLength(31);
  for (const r of rows.slice(1)) {
    expect(r[4]).toBe(s.orgSlug);
    expect(r[6]).toMatch(/^[A-Za-z0-9]{10}$/);
    imported.set(r[5]!, r[6]!);
  }
  expect([...imported.keys()].sort()[0]).toBe("import.01");

  // Ro'yxatda 30 ta (server-side sahifalash: 20 + 10)
  await page.goto("/teacher/students?q=import.");
  await expect(page.getByTestId("pagination-summary")).toContainText("jami 30");
  await expect(page.getByTestId("student-row")).toHaveCount(20);
  await page.getByRole("link", { name: /Keyingi/ }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(page.getByTestId("student-row")).toHaveCount(10);

  // Import qilingan o'quvchi Excel'dagi parol bilan kiradi
  await expectStudentCanLogin(browser, "import.07", imported.get("import.07")!);
});

test("o'quvchini tahrirlash, faolsizlantirish (kira olmaydi) va soft delete", async ({
  page,
  browser,
}) => {
  await login(page, s.teacher.email, s.teacher.password);
  await expect(page).toHaveURL(/\/teacher$/);
  await page.goto("/teacher/students?q=import.02");
  await page
    .getByTestId("student-row")
    .getByRole("link", { name: /Tahrirlash/ })
    .click();
  await expect(page).toHaveURL(/\/teacher\/students\/[0-9a-f-]{36}$/);
  const studentUrl = page.url();

  await page.getByLabel("Familiya").fill("Tahrirov");
  await page.getByTestId("student-save").click();
  await expect(page.getByTestId("student-saved")).toBeVisible();
  await expect(page.getByTestId("student-title")).toContainText("Tahrirov");

  await page.getByTestId("student-deactivate").click();
  await expect(page.getByTestId("student-status")).toHaveText("Faolsizlantirilgan");

  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await login(p, "import.02", imported.get("import.02")!, s.orgSlug);
  await expect(p.getByTestId("login-error")).toContainText("Hisobingiz faol emas");
  await ctx.close();

  // Faol emaslar filtri
  await page.goto("/teacher/students?status=inactive");
  await expect(page.getByTestId("student-row")).toHaveCount(1);
  await expect(page.getByTestId("student-row")).toContainText("Tahrirov");

  // Soft delete
  await page.goto(studentUrl);
  await page.getByTestId("student-delete").click();
  await page.getByTestId("student-delete-confirm").click();
  await expect(page).toHaveURL(/\/teacher\/students\?saved=deleted$/);
  await page.goto("/teacher/students?q=import.02");
  await expect(page.getByTestId("student-row")).toHaveCount(0);
  await page.goto(studentUrl);
  await expect(page.getByRole("heading", { name: "Sahifa topilmadi" })).toBeVisible();
});

test("eksport: CSV va Excel; '=' bilan boshlanuvchi qiymat formula sifatida bajarilmaydi", async ({
  page,
}) => {
  // Egasi formula ko'rinishidagi nomli sinf yaratadi va o'qituvchini rahbar qiladi
  await login(page, s.owner.email, s.owner.password);
  await expect(page).toHaveURL(/\/teacher$/);
  await page.goto("/teacher/classes/new");
  await page.getByLabel("Sinf nomi").fill("=2+3");
  await page.getByLabel("Sinf rahbari").selectOption({ label: s.teacher.fullName });
  await page.getByTestId("class-submit").click();
  await expect(page).toHaveURL(/saved=created/);

  // O'qituvchi import.03 ni shu sinfga o'tkazadi
  await page.context().clearCookies();
  await login(page, s.teacher.email, s.teacher.password);
  await expect(page).toHaveURL(/\/teacher$/);
  await page.goto("/teacher/students?q=import.03");
  await page
    .getByTestId("student-row")
    .getByRole("link", { name: /Tahrirlash/ })
    .click();
  const formulaClass = await page
    .locator("select[name=classId] option", { hasText: "=2+3" })
    .getAttribute("value");
  await page.getByLabel("Sinf").selectOption(formulaClass!);
  await page.getByTestId("student-save").click();
  await expect(page.getByTestId("student-saved")).toBeVisible();

  const csv = await page.request.get("/teacher/students/export?format=csv&q=import.03");
  expect(csv.status()).toBe(200);
  expect(csv.headers()["content-type"]).toContain("text/csv");
  const body = await csv.text();
  expect(body).toContain("import.03");
  expect(body).toContain("'=2+3");
  expect(body).not.toMatch(/(^|,)=2\+3/m);

  const xlsx = await page.request.get("/teacher/students/export?format=xlsx&q=import.");
  expect(xlsx.status()).toBe(200);
  const rows = await readXlsx(await xlsx.body());
  expect(rows[0]).toEqual(["№", "F.I.Sh.", "Login", "Sinf", "Holat"]);
  expect(rows).toHaveLength(1 + 29); // import.02 o'chirilgan
  expect(rows.find((r) => r[2] === "import.03")?.[3]).toBe("'=2+3");

  // Tizimga kirmagan foydalanuvchi eksport qila olmaydi
  const anon = await page.context().browser()!.newContext();
  const res = await anon.request.get(
    `${test.info().project.use.baseURL}/teacher/students/export?format=csv`,
    {
      maxRedirects: 0,
    },
  );
  expect([302, 303, 307, 401]).toContain(res.status());
  await anon.close();
});

test("barcha amallar audit_logs'ga yozilgan (parol yozilmagan)", async () => {
  const admin = adminClient();
  const { data, error } = await admin
    .from("audit_logs")
    .select("action, status, metadata")
    .eq("organization_id", s.orgId)
    .eq("status", "success");
  expect(error).toBeNull();
  const actions = new Set((data ?? []).map((r) => r.action));
  for (const a of [
    "class.create",
    "class.update",
    "class.delete",
    "student.create",
    "students.import",
    "student.update",
    "student.set_active",
    "student.delete",
    "students.export",
  ]) {
    expect(actions.has(a), `audit: ${a}`).toBe(true);
  }
  const importLog = (data ?? []).find((r) => r.action === "students.import");
  expect((importLog?.metadata as { created?: number })?.created).toBe(30);
  // Hech bir audit yozuvida parol yo'q
  const allMeta = JSON.stringify((data ?? []).map((r) => r.metadata));
  for (const pw of imported.values()) expect(allMeta.includes(pw)).toBe(false);
});
