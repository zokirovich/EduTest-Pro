import "server-only";

import { publicEnv } from "@/lib/env/public";
import { serverEnv } from "@/lib/env/server";
import { sentryEnabled } from "@/lib/monitoring/sentry";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

import { DEMO_ORG_SLUG, summarizeHealth, type HealthReport } from "./health-summary";

export type { HealthReport, HealthWarning } from "./health-summary";

/**
 * Health-check (GET /api/health): ilova va unga bog'liq xizmatlar holati.
 * Monitoring (masalan UptimeRobot, Vercel) shu manzilni tekshiradi: 200 — ishlayapti, 503 — muammo.
 *
 * Javobda maxfiy ma'lumot yo'q: kalitlar, URL'lar, foydalanuvchi ma'lumotlari qaytarilmaydi —
 * faqat holat belgilari va ogohlantirish kodlari.
 */

export function isProductionDeployment(): boolean {
  if (process.env.VERCEL) return process.env.VERCEL_ENV === "production";
  return process.env.NODE_ENV === "production";
}

async function checkAuth(): Promise<{ ok: boolean; latencyMs: number | null }> {
  const env = publicEnv();
  const started = Date.now();
  try {
    const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/health`, {
      headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY },
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    return { ok: res.ok, latencyMs: res.ok ? Date.now() - started : null };
  } catch {
    return { ok: false, latencyMs: null };
  }
}

/** Baza javob beradimi va demo maktab bormi (service role, faqat mavjudlik — ma'lumot qaytmaydi). */
async function checkDatabase(): Promise<{ ok: boolean; demoOrg: boolean }> {
  try {
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin
      .from("organizations")
      .select("id")
      .eq("slug", DEMO_ORG_SLUG)
      .limit(1)
      .abortSignal(AbortSignal.timeout(4000));
    if (error) return { ok: false, demoOrg: false };
    return { ok: true, demoOrg: (data ?? []).length > 0 };
  } catch {
    return { ok: false, demoOrg: false };
  }
}

export async function checkHealth(): Promise<HealthReport> {
  const env = serverEnv();
  const [auth, db] = await Promise.all([checkAuth(), checkDatabase()]);
  return summarizeHealth({
    authOk: auth.ok,
    dbOk: db.ok,
    latencyMs: auth.latencyMs,
    redis: Boolean(env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN),
    sentry: sentryEnabled(),
    demoOrg: db.demoOrg,
    production: isProductionDeployment(),
    version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "dev",
    now: new Date(),
  });
}
