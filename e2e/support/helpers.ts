import { expect, type Page } from "@playwright/test";

export async function login(page: Page, identifier: string, password: string, orgSlug = "") {
  await page.goto("/login");
  await page.getByLabel("Login yoki email").fill(identifier);
  await page.getByLabel("Maktab kodi").fill(orgSlug);
  await page.getByLabel("Parol", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Kirish", exact: true }).click();
}

/** Sahifada gorizontal skroll (kontent ekrandan chiqib ketishi) yo'qligini tekshiradi. */
export async function expectNoHorizontalOverflow(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    scrollWidth,
    `sahifa kengligi ${scrollWidth}px > ekran ${innerWidth}px`,
  ).toBeLessThanOrEqual(innerWidth + 1);
}

export const VIEWPORTS = [
  { name: "mobil", width: 375, height: 812 },
  { name: "planshet", width: 768, height: 1024 },
  { name: "desktop", width: 1280, height: 800 },
] as const;
