import { expect, test, type Page } from "@playwright/test";

import { loadState, type E2EState } from "./support/fixture-data";

/**
 * 2-bosqich E2E: kirish, rollar bo'yicha himoya, majburiy parol almashtirish,
 * brute-force bloki, o'qituvchi tomonidan parolni tiklash, chiqish, xavfsizlik headerlari.
 * Testlar ketma-ket ishlaydi (blok va parol tiklash bir-biriga bog'liq).
 */
test.describe.configure({ mode: "serial" });

let s: E2EState;
test.beforeAll(() => {
  s = loadState();
});

const INVALID = "Login yoki parol noto'g'ri";
const LOCKED = "vaqtincha bloklandi";

async function login(page: Page, identifier: string, password: string, orgSlug = "") {
  await page.goto("/login");
  await page.getByLabel("Login yoki email").fill(identifier);
  await page.getByLabel("Maktab kodi").fill(orgSlug);
  await page.getByLabel("Parol", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Kirish", exact: true }).click();
}

test("o'qituvchi email bilan kiradi va /teacher ga tushadi", async ({ page }) => {
  await login(page, s.teacher.email, s.teacher.password);
  await expect(page).toHaveURL(/\/teacher$/);
  await expect(page.getByTestId("teacher-title")).toBeVisible();
  await expect(page.getByTestId("user-role")).toHaveText("O'qituvchi");
  await expect(page.getByTestId("org-code")).toHaveText(s.orgSlug);
});

test("o'qituvchi login + maktab kodi bilan ham kiradi", async ({ page }) => {
  await login(page, s.teacher.login, s.teacher.password, s.orgSlug);
  await expect(page).toHaveURL(/\/teacher$/);
});

test("o'quvchi kiradi va /teacher, /admin ga kira OLMAYDI", async ({ page }) => {
  await login(page, s.student.login, s.student.password, s.orgSlug);
  await expect(page).toHaveURL(/\/student$/);
  await expect(page.getByTestId("student-title")).toContainText(s.student.fullName);

  await page.goto("/teacher");
  await expect(page).toHaveURL(/\/student$/);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/student$/);
});

test("o'qituvchi /student va /admin ga kira OLMAYDI", async ({ page }) => {
  await login(page, s.teacher.email, s.teacher.password);
  await expect(page).toHaveURL(/\/teacher$/);
  await page.goto("/student");
  await expect(page).toHaveURL(/\/teacher$/);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/teacher$/);
});

test("kirmagan foydalanuvchi himoyalangan sahifadan /login ga yo'naltiriladi", async ({ page }) => {
  for (const path of ["/teacher", "/student", "/admin"]) {
    await page.goto(path);
    await expect(page).toHaveURL(new RegExp(`/login\\?next=${encodeURIComponent(path)}$`));
  }
});

test("to'g'ridan-to'g'ri HTTP so'rov ham serverda rad etiladi (UI chetlab o'tilsa ham)", async ({
  page,
}) => {
  // O'quvchi cookie'si bilan /teacher ni brauzersiz so'raymiz — server redirect qiladi,
  // o'qituvchi sahifasi HTML'i umuman qaytmaydi.
  await login(page, s.student.login, s.student.password, s.orgSlug);
  await expect(page).toHaveURL(/\/student$/);
  const res = await page.request.get("/teacher", { maxRedirects: 0 });
  expect([302, 303, 307, 308]).toContain(res.status());
  expect(res.headers()["location"]).toContain("/student");
});

test("yangi o'quvchi parolni almashtirishga majbur", async ({ page }) => {
  await login(page, s.freshStudent.login, s.freshStudent.password, s.orgSlug);
  await expect(page).toHaveURL(/\/change-password$/);
  await expect(page.getByTestId("must-change-notice")).toBeVisible();

  await page.goto("/student");
  await expect(page).toHaveURL(/\/change-password$/);

  const newPassword = `Yangi${Date.now()}x`;
  await page.getByLabel("Joriy (vaqtinchalik) parol").fill(s.freshStudent.password);
  await page.getByLabel("Yangi parol", { exact: true }).fill(newPassword);
  await page.getByLabel("Yangi parolni takrorlang").fill(newPassword);
  await page.getByRole("button", { name: "Saqlash" }).click();
  await expect(page).toHaveURL(/\/student$/);
});

test("5 ta noto'g'ri paroldan keyin hisob bloklanadi (to'g'ri parol ham o'tmaydi)", async ({
  page,
}) => {
  for (let i = 1; i <= 4; i++) {
    await login(page, s.lockedStudent.login, `notogri-${i}-parol`, s.orgSlug);
    await expect(page.getByTestId("login-error")).toContainText(INVALID);
  }
  await login(page, s.lockedStudent.login, "notogri-5-parol", s.orgSlug);
  await expect(page.getByTestId("login-error")).toContainText(LOCKED);

  // 6-urinish TO'G'RI parol bilan — baribir blok
  await login(page, s.lockedStudent.login, s.lockedStudent.password, s.orgSlug);
  await expect(page.getByTestId("login-error")).toContainText(LOCKED);
  await expect(page).toHaveURL(/\/login/);
});

test("o'qituvchi bloklangan o'quvchi parolini tiklaydi, o'quvchi vaqtinchalik parol bilan kiradi", async ({
  page,
  browser,
}) => {
  await login(page, s.teacher.email, s.teacher.password);
  await expect(page).toHaveURL(/\/teacher$/);

  await page.goto("/teacher/students");
  page.once("dialog", (d) => d.accept());
  const row = page.getByRole("row", { name: new RegExp(s.lockedStudent.login) });
  await row.getByRole("button", { name: "Parolni tiklash" }).click();
  const box = page.getByTestId("temp-password");
  await expect(box).toBeVisible();
  const text = (await box.locator("pre").textContent()) ?? "";
  const tempPassword = text
    .split("\n")
    .find((l) => l.startsWith("Parol:"))
    ?.replace("Parol:", "")
    .trim();
  expect(tempPassword).toBeTruthy();

  const studentContext = await browser.newContext();
  const studentPage = await studentContext.newPage();
  await login(studentPage, s.lockedStudent.login, tempPassword!, s.orgSlug);
  await expect(studentPage).toHaveURL(/\/change-password$/);
  await studentContext.close();
});

test("chiqish sessiyani tugatadi", async ({ page }) => {
  await login(page, s.student.login, s.student.password, s.orgSlug);
  await expect(page).toHaveURL(/\/student$/);
  await page.getByRole("button", { name: "Chiqish" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/student");
  await expect(page).toHaveURL(/\/login\?next=/);
});

test("sessiya cookie'si httpOnly va SameSite=Lax", async ({ page, context }) => {
  await login(page, s.student.login, s.student.password, s.orgSlug);
  await expect(page).toHaveURL(/\/student$/);
  const authCookies = (await context.cookies()).filter((c) => c.name.startsWith("sb-"));
  expect(authCookies.length).toBeGreaterThan(0);
  for (const c of authCookies) {
    expect(c.httpOnly, c.name).toBe(true);
    expect(c.sameSite, c.name).toBe("Lax");
  }
  // JavaScript sessiya tokenini o'qiy olmaydi
  const visible = await page.evaluate(() => document.cookie);
  expect(visible).not.toContain("sb-");
});

test("CSP va boshqa xavfsizlik headerlari", async ({ request }) => {
  const res = await request.get("/login");
  const h = res.headers();
  const csp = h["content-security-policy"] ?? "";
  expect(csp).toMatch(/script-src [^;]*'nonce-[A-Za-z0-9_-]+'/);
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).not.toMatch(/script-src [^;]*'unsafe-inline'/);
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(h["strict-transport-security"]).toContain("max-age=");
});
