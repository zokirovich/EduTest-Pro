import { loadEnvConfig } from "@next/env";
import { defineConfig, devices } from "@playwright/test";

// .env.local'dagi Supabase kalitlari global-setup/teardown uchun kerak (test foydalanuvchilarini yaratish).
loadEnvConfig(process.cwd());

const PORT = Number(process.env.PORT ?? 3000);
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "./e2e",
  testIgnore: ["**/support/**"],
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: process.env.CI ? "github" : "list",
  // Dev rejimda sahifa birinchi ochilganda kompilyatsiya qilinadi, Supabase (Frankfurt) bilan
  // bir necha so'rov ham bor — birinchi kirish 20+ soniya olishi mumkin. 30+ daqiqalik to'liq
  // ishga tushirish oxirida sekin kompyuterda kompilyatsiya 20 s gacha cho'ziladi, shuning uchun 5 daqiqa.
  timeout: 300_000,
  expect: { timeout: 45_000 },
  globalSetup: "./e2e/support/global-setup.ts",
  globalTeardown: "./e2e/support/global-teardown.ts",
  use: {
    baseURL,
    locale: "uz-UZ",
    timezoneId: "Asia/Tashkent",
    trace: "retain-on-failure",
    navigationTimeout: 60_000,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: "npm run dev",
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
        // Server xatolari (masalan, "[action] kutilmagan xato") test natijasi bilan birga ko'rinsin.
        stdout: "pipe",
        stderr: "pipe",
      },
});
