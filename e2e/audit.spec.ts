import { expect, test } from "@playwright/test";

import { adminClient, loadState, type E2EState } from "./support/fixture-data";
import { login } from "./support/helpers";
import { rowsPresent, seedWrite } from "./support/seed";

/**
 * 10-bosqich, 3-band: audit jurnali sahifasi.
 *  - o'qituvchi faqat o'ziga tegishli yozuvlarni ko'radi (o'z amali, o'z o'quvchisi profili),
 *    tashkilotning boshqa yozuvlarini va IP manzillarni ko'rmaydi;
 *  - filtrlar (bajaruvchi, amal turi, natija) va "Tozalash" ishlaydi, obyektga havola ochiladi;
 *  - ega hamma yozuvni va IP'ni ko'radi; o'quvchi sahifaga kira olmaydi.
 */
test.describe.configure({ mode: "serial", timeout: 180_000 });

const IP = "203.0.113.77";
let s: E2EState;
const ids: string[] = [];

test.beforeAll(async () => {
  s = loadState();
  const admin = adminClient();
  const now = Date.now();
  const rows = [
    // o'qituvchining o'z amali (xato bilan tugagan)
    {
      actor_id: s.teacher.id,
      actor_role: "teacher" as const,
      action: "results.export",
      status: "error",
      entity_type: "exam_result",
      entity_id: null,
    },
    // ega o'qituvchi sinfidagi o'quvchi parolini tiklagan — o'qituvchiga ko'rinadi
    {
      actor_id: s.owner.id,
      actor_role: "owner" as const,
      action: "users.reset_student_password",
      status: "success",
      entity_type: "profile",
      entity_id: s.student.id,
    },
    // ega sinfni tahrirlagan — o'qituvchiga KO'RINMAYDI (faqat admin/ega)
    {
      actor_id: s.owner.id,
      actor_role: "owner" as const,
      action: "class.update",
      status: "success",
      entity_type: "class",
      entity_id: s.classId,
    },
  ].map((r, i) => ({
    ...r,
    id: crypto.randomUUID(),
    organization_id: s.orgId,
    ip: IP,
    metadata: { e2e: "audit" },
    created_at: new Date(now - (3 - i) * 1000).toISOString(),
  }));
  ids.push(...rows.map((r) => r.id));
  await seedWrite(
    "audit rows",
    () => admin.from("audit_logs").insert(rows),
    rowsPresent(() => admin.from("audit_logs").select("id").in("id", ids), rows.length),
  );
});

test("o'qituvchi: faqat o'ziga tegishli yozuvlar, filtrlar ishlaydi, IP ko'rinmaydi", async ({
  page,
}) => {
  await login(page, s.teacher.email, s.teacher.password);
  await expect(page).toHaveURL(/\/teacher$/);

  // Menyuda "Auditlar" bor
  const nav = page.getByRole("navigation", { name: "Asosiy menyu" });
  await nav.getByRole("link", { name: "Auditlar", exact: true }).click();
  await expect(page).toHaveURL(/\/teacher\/audit$/);
  await expect(page.getByRole("heading", { level: 1, name: "Audit jurnali" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "IP" })).toHaveCount(0);
  await expect(page.getByText(IP)).toHaveCount(0);

  // Natija = Xato → o'zining results.export yozuvi
  await page.getByLabel("Natija").selectOption("error");
  await page.getByTestId("audit-apply").click();
  await expect(page).toHaveURL(/status=error/);
  await expect(
    page.locator('[data-testid="audit-row"][data-action="results.export"]').first(),
  ).toBeVisible();
  await expect(page.locator('[data-testid="audit-row"]:not([data-status="error"])')).toHaveCount(0);
  await expect(
    page.locator('[data-testid="audit-row"][data-action="results.export"]').first(),
  ).toContainText("Siz");

  // Tozalash → filtrsiz
  await page.getByTestId("audit-reset").click();
  await expect(page).toHaveURL(/\/teacher\/audit$/);
  await expect(page.getByLabel("Natija")).toHaveValue("all");

  // Bajaruvchi = ega, amal turi = sinflar va o'quvchilar
  await page.getByLabel("Bajaruvchi (ism yoki login)").fill(s.owner.fullName);
  await page.getByLabel("Amal turi").selectOption("roster");
  await page.getByTestId("audit-apply").click();
  await expect(page).toHaveURL(/category=roster/);
  const reset = page.locator(
    '[data-testid="audit-row"][data-action="users.reset_student_password"]',
  );
  await expect(reset.first()).toBeVisible();
  // Sinf tahriri (ega amali) o'qituvchiga ko'rinmaydi
  await expect(page.locator('[data-testid="audit-row"][data-action="class.update"]')).toHaveCount(
    0,
  );

  // Obyektga havola: o'quvchi sahifasi ochiladi
  await reset.first().getByRole("link", { name: "O'quvchi" }).click();
  await expect(page).toHaveURL(new RegExp(`/teacher/students/${s.student.id}$`));
  await expect(page.getByTestId("edit-student-form")).toBeVisible();
});

test("ega: tashkilotning barcha yozuvlari va IP manzil ko'rinadi", async ({ page }) => {
  await login(page, s.owner.email, s.owner.password);
  await expect(page).toHaveURL(/\/teacher$/);
  await page.goto(`/teacher/audit?category=roster&q=${encodeURIComponent(s.owner.fullName)}`);
  await expect(page.getByRole("columnheader", { name: "IP" })).toBeVisible();
  await expect(
    page.locator('[data-testid="audit-row"][data-action="class.update"]').first(),
  ).toBeVisible();
  await expect(page.getByText(IP).first()).toBeVisible();
});

test("o'quvchi audit sahifasini ocha olmaydi", async ({ page }) => {
  await login(page, s.student.login, s.student.password, s.orgSlug);
  await expect(page).toHaveURL(/\/student$/);
  await page.goto("/teacher/audit");
  await expect(page).toHaveURL(/\/student$/);
});
