import { expect, test } from "@playwright/test";

test("bosh sahifa o'zbek tilida ochiladi va tizim holatini ko'rsatadi", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "uz");
  await expect(page.getByRole("heading", { level: 1, name: "EduTest Pro" })).toBeVisible();
  await expect(page.getByText("Tizim holati")).toBeVisible();
  await expect(page.getByText("Muhit sozlamalari")).toBeVisible();
});

test("health endpoint JSON qaytaradi va maxfiy kalit oshkor qilmaydi", async ({ request }) => {
  const res = await request.get("/api/health");
  expect([200, 503]).toContain(res.status());
  const body = await res.json();
  expect(body).toMatchObject({ env: "ok" });
  expect(JSON.stringify(body)).not.toMatch(/service|secret|key/i);
});

test("xavfsizlik headerlari o'rnatilgan", async ({ request }) => {
  const res = await request.get("/");
  expect(res.headers()["x-frame-options"]).toBe("DENY");
  expect(res.headers()["x-content-type-options"]).toBe("nosniff");
  expect(res.headers()["x-powered-by"]).toBeUndefined();
});

test("mavjud bo'lmagan sahifa 404 va o'zbekcha xabar", async ({ page }) => {
  const res = await page.goto("/bunday-sahifa-yoq");
  expect(res?.status()).toBe(404);
  await expect(page.getByText("Sahifa topilmadi")).toBeVisible();
});
