import { expect, type Page } from "@playwright/test";

export async function login(page: Page, identifier: string, password: string, orgSlug = "") {
  await page.goto("/login");
  await page.getByLabel("Login yoki email").fill(identifier);
  await page.getByLabel("Maktab kodi").fill(orgSlug);
  await page.getByLabel("Parol", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Kirish", exact: true }).click();
}

/**
 * Sahifada gorizontal skroll (kontent ekrandan chiqib ketishi) yo'qligini tekshiradi.
 * Yiqilsa, xabarda ekrandan chiqqan elementlar ko'rsatiladi — qaysi biri aybdorligini darhol ko'rish uchun.
 */
export async function expectNoHorizontalOverflow(page: Page) {
  const { scrollWidth, innerWidth, culprits } = await page.evaluate(() => {
    const vw = window.innerWidth;
    const list: string[] = [];
    for (const el of Array.from(document.querySelectorAll("body *"))) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.right > vw + 1) {
        const cls = (el.getAttribute("class") ?? "").split(/\s+/).slice(0, 4).join(".");
        const text = (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
        list.push(
          `<${el.tagName.toLowerCase()}${cls ? `.${cls}` : ""}> o'ng=${Math.round(r.right)}px "${text}"`,
        );
      }
      if (list.length >= 5) break;
    }
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: vw,
      culprits: list,
    };
  });
  expect(
    scrollWidth,
    `sahifa kengligi ${scrollWidth}px > ekran ${innerWidth}px. Ekrandan chiqqanlar:\n${culprits.join("\n")}`,
  ).toBeLessThanOrEqual(innerWidth + 1);
}

export const VIEWPORTS = [
  { name: "mobil", width: 375, height: 812 },
  { name: "planshet", width: 768, height: 1024 },
  { name: "desktop", width: 1280, height: 800 },
] as const;
