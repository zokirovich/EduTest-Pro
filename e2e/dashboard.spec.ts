import { expect, test } from "@playwright/test";

import { loadState, type E2EState } from "./support/fixture-data";
import { expectNoHorizontalOverflow, login, VIEWPORTS } from "./support/helpers";

/**
 * 3-bosqich smoke testlari: dashboard ma'lumotlari bazadan keladi, sahifalar
 * 375 / 768 / 1280 px da to'g'ri ko'rinadi, navigatsiya va dark mode ishlaydi.
 *
 * Test ma'lumotlari (global-setup): 1 sinf, 3 o'quvchi, 1 bank, 2 imtihon (1 faol, 1 yakunlangan),
 * yakunlangan imtihonda 2 natija: 50% va 100% → o'rtacha 75%.
 */
test.describe.configure({ mode: "serial" });

let s: E2EState;
test.beforeAll(() => {
  s = loadState();
});

test.describe("o'qituvchi dashboardi", () => {
  test.beforeEach(async ({ page }) => {
    await login(page, s.teacher.email, s.teacher.password);
    await expect(page).toHaveURL(/\/teacher$/);
  });

  test("kartalar bazadagi haqiqiy raqamlarni ko'rsatadi", async ({ page }) => {
    const expected: Record<string, string> = {
      "stat-students": "3",
      "stat-classes": "1",
      "stat-banks": "1",
      "stat-exams": "2",
      "stat-active": "1",
      "stat-completed": "1",
      "stat-average": "75.0%",
    };
    for (const [id, value] of Object.entries(expected)) {
      await expect(page.getByTestId(`${id}-value`), id).toHaveText(value);
    }
  });

  test("4 ta grafik ma'lumot bilan chiziladi", async ({ page }) => {
    for (const id of ["chart-by-exam", "chart-by-class", "chart-top", "chart-trend"]) {
      const card = page.getByTestId(id);
      await expect(card).toBeVisible();
      await expect(card.getByTestId("empty-state"), `${id} bo'sh bo'lmasligi kerak`).toHaveCount(0);
      await expect(card.locator("svg.recharts-surface")).toBeVisible();
    }
    // Ekran o'quvchilar uchun jadvalda haqiqiy imtihon nomi bor
    await expect(page.getByTestId("chart-by-exam").locator("table.sr-only")).toContainText(
      s.completedExamTitle,
    );
  });

  test("sidebar orqali barcha bo'limlar ochiladi", async ({ page }) => {
    const sections = [
      ["Sinflar", /\/teacher\/classes$/],
      ["O'quvchilar", /\/teacher\/students$/],
      ["Test banklari", /\/teacher\/banks$/],
      ["Imtihonlar", /\/teacher\/exams$/],
      ["Natijalar", /\/teacher\/results$/],
      ["Sozlamalar", /\/teacher\/settings$/],
      ["Dashboard", /\/teacher$/],
    ] as const;
    const nav = page.getByRole("navigation", { name: "Asosiy menyu" });
    for (const [label, url] of sections) {
      await nav.getByRole("link", { name: label, exact: true }).click();
      await expect(page).toHaveURL(url);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(nav.getByRole("link", { name: label, exact: true })).toHaveAttribute(
        "aria-current",
        "page",
      );
    }
  });

  test("oddiy o'qituvchi: Auditlar ochiladi (faqat o'z yozuvlari), Boshqaruv yo'q", async ({
    page,
  }) => {
    // 10-bosqich: audit jurnali o'qituvchiga ham ochiq, lekin IP va begona yozuvlarsiz (e2e/audit.spec.ts)
    await expect(page.getByRole("link", { name: "Auditlar" })).toHaveCount(1);
    await page.goto("/teacher/audit");
    await expect(page).toHaveURL(/\/teacher\/audit$/);
    await expect(page.getByRole("heading", { level: 1, name: "Audit jurnali" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "IP" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Boshqaruv" })).toHaveCount(0);
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/teacher$/);
  });

  test("natijalar sahifasida haqiqiy natijalar", async ({ page }) => {
    await page.goto("/teacher/results");
    const rows = page.locator("tbody tr");
    await expect(rows).toHaveCount(2);
    await expect(page.getByText(s.lockedStudent.fullName)).toBeVisible();
    await expect(page.getByText("100.0%")).toBeVisible();
  });

  test("dark mode almashadi va eslab qolinadi", async ({ page, context }) => {
    const html = page.locator("html");
    for (let i = 0; i < 3 && !(await html.getAttribute("class"))?.includes("dark"); i++) {
      await page.getByTestId("theme-toggle").first().click();
    }
    await expect(html).toHaveClass(/dark/);
    const theme = (await context.cookies()).find((c) => c.name === "theme")?.value;
    expect(theme).toBe("dark");
    await page.reload();
    await expect(html).toHaveClass(/dark/); // server cookie'dan render qiladi (yorug' chaqnashsiz)
  });
});

test.describe("o'quvchi dashboardi", () => {
  test.beforeEach(async ({ page }) => {
    await login(page, s.student.login, s.student.password, s.orgSlug);
    await expect(page).toHaveURL(/\/student$/);
  });

  test("ism, sinf, mavjud imtihon va 'Boshlash' (faqat faol vaqtda)", async ({ page }) => {
    await expect(page.getByTestId("student-title")).toContainText(s.student.fullName);
    await expect(page.getByTestId("student-classes")).toContainText("E2E-A");
    const cards = page.getByTestId("exam-card");
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText("E2E faol imtihon");
    await expect(cards.first().getByTestId("exam-start")).toHaveAttribute(
      "href",
      `/student/exams/${s.activeExamId}`,
    );
  });

  test("tarixda faqat o'z natijasi (50%)", async ({ page }) => {
    const rows = page.getByTestId("history-table").locator("tbody tr");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(s.completedExamTitle);
    await expect(rows.first()).toContainText("50.0%");
    // boshqa o'quvchi (100%) ma'lumoti ko'rinmaydi
    await expect(page.getByText(s.lockedStudent.fullName)).toHaveCount(0);
    await expect(page.getByText("100.0%")).toHaveCount(0);
  });

  test("profil sahifasi", async ({ page }) => {
    await page
      .getByRole("navigation", { name: "Asosiy menyu" })
      .getByRole("link", { name: "Profil" })
      .click();
    await expect(page).toHaveURL(/\/student\/profile$/);
    await expect(page.getByTestId("student-profile")).toContainText(s.student.login);
  });

  test("boshqa imtihon ID'si bilan sahifa ochilmaydi (404)", async ({ page }) => {
    // loading.tsx tufayli javob oqim (streaming) bilan keladi: status sarlavhasi 200 bo'lib
    // erta yuboriladi, notFound() esa keyin "topilmadi" sahifasini chizadi. Shuning uchun
    // status kodini emas, sahifa MAZMUNINI tekshiramiz: imtihon ma'lumoti chiqmasligi shart.
    await page.goto(`/student/exams/${s.orgId}`); // mavjud bo'lmagan imtihon
    await expect(page.getByRole("heading", { name: "Sahifa topilmadi" })).toBeVisible();
    await expect(page.getByTestId("exam-info")).toHaveCount(0);
    await expect(page.getByText("E2E faol imtihon")).toHaveCount(0);
  });
});

for (const vp of VIEWPORTS) {
  test.describe(`${vp.name} (${vp.width}px)`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test("o'qituvchi dashboardi to'g'ri joylashadi", async ({ page }) => {
      await login(page, s.teacher.email, s.teacher.password);
      await expect(page).toHaveURL(/\/teacher$/);
      await expect(page.getByTestId("stat-students")).toBeVisible();
      await expect(page.getByTestId("chart-by-exam").locator("svg.recharts-surface")).toBeVisible();
      await expectNoHorizontalOverflow(page);
      // Skrinshot dashboard to'liq yuklangandan keyin, boshqa sahifaga o'tishdan OLDIN olinadi.
      await page.screenshot({
        path: `test-results/screens/teacher-${vp.width}.png`,
        fullPage: true,
      });

      if (vp.width < 1024) {
        const button = page.getByTestId("mobile-menu-button");
        await expect(button).toBeVisible();
        await button.click();
        const nav = page.getByTestId("mobile-nav");
        await expect(nav.getByRole("link", { name: "Natijalar" })).toBeVisible();
        await nav.getByRole("link", { name: "Natijalar" }).click();
        await expect(page).toHaveURL(/\/teacher\/results$/);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expectNoHorizontalOverflow(page);
      } else {
        await expect(page.getByTestId("mobile-menu-button")).toBeHidden();
        await expect(
          page
            .getByRole("navigation", { name: "Asosiy menyu" })
            .getByRole("link", { name: "Natijalar" }),
        ).toBeVisible();
      }
    });

    test("o'quvchi dashboardi to'g'ri joylashadi", async ({ page }) => {
      await login(page, s.student.login, s.student.password, s.orgSlug);
      await expect(page).toHaveURL(/\/student$/);
      await expect(page.getByTestId("exam-card")).toBeVisible();
      // Tarix jadvalida ball ustuni har qanday ekranda ko'rinadigan joyda bo'lishi shart.
      // (jadval konteyneri gorizontal skroll qiladi, shuning uchun badge konteyner chegarasidan chiqmasligini tekshiramiz).
      const scoreFits = await page
        .getByTestId("history-table")
        .getByText("50.0%")
        .evaluate((badge) => {
          const container = badge.closest('[data-slot="table-container"]');
          if (!container) return false;
          return badge.getBoundingClientRect().right <= container.getBoundingClientRect().right + 1;
        });
      expect(scoreFits).toBe(true);
      await expectNoHorizontalOverflow(page);
      await page.screenshot({
        path: `test-results/screens/student-${vp.width}.png`,
        fullPage: true,
      });
    });
  });
}
