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
  expect(["ok", "unreachable"]).toContain(body.database);
  expect(["redis", "memory"]).toContain(body.rateLimit);
  expect(["sentry", "off"]).toContain(body.errorTracking);
  expect(Array.isArray(body.warnings)).toBe(true);
  expect(res.headers()["cache-control"]).toContain("no-store");
  expect(JSON.stringify(body)).not.toMatch(/service|secret|key/i);
});

test("brauzer xatolari endpointi: faqat o'z saytidan va to'g'ri formatda qabul qiladi", async ({
  request,
  baseURL,
}) => {
  const good = { message: "E2E sinov xatosi", path: "/teacher", digest: "e2e" };
  // Begona sayt (Origin boshqa) — 403
  const foreign = await request.post("/api/client-errors", {
    data: good,
    headers: { origin: "https://begona.example" },
  });
  expect(foreign.status()).toBe(403);
  // Noto'g'ri format (ortiqcha maydon, yo'l "/" bilan boshlanmaydi) — 400
  const bad = await request.post("/api/client-errors", {
    data: { ...good, path: "javascript:alert(1)", extra: 1 },
    headers: { origin: baseURL! },
  });
  expect(bad.status()).toBe(400);
  // To'g'ri — 200 (logga yoziladi, SENTRY_DSN bo'lsa Sentry'ga)
  const ok = await request.post("/api/client-errors", {
    data: good,
    headers: { origin: baseURL! },
  });
  expect(ok.status()).toBe(200);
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
