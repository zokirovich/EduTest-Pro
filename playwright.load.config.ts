import { loadEnvConfig } from "@next/env";
import { defineConfig } from "@playwright/test";

/**
 * Yuk testi (10-bosqich, 4-band): `npm run test:load`.
 * Oddiy E2E'dan alohida: ilova PRODUCTION rejimda (`next build && next start`) ishga tushiriladi —
 * dev rejimdagi kompilyatsiya o'lchovni buzmasin. Tayyor serverga qarshi: LOAD_BASE_URL=https://...
 */
loadEnvConfig(process.cwd());

const PORT = Number(process.env.LOAD_PORT ?? 3100);
const baseURL = process.env.LOAD_BASE_URL ?? `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "./load",
  testMatch: "**/*.load.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "list",
  timeout: 45 * 60_000,
  use: { baseURL },
  webServer: process.env.LOAD_BASE_URL
    ? undefined
    : {
        command: `npm run build && npx next start -p ${PORT}`,
        url: baseURL,
        reuseExistingServer: false,
        timeout: 15 * 60_000,
        stdout: "ignore",
        stderr: "pipe",
      },
});
