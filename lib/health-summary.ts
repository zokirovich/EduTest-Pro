/**
 * Health-check hisobotini yig'ish — sof funksiya (tarmoqsiz), lib/health.ts ishlatadi.
 * Javobda maxfiy ma'lumot yo'q: faqat holat belgilari va ogohlantirish kodlari.
 */

export const DEMO_ORG_SLUG = "demo-maktab";

export type HealthWarning =
  /** Production'da Upstash sozlanmagan: so'rovlar cheklovi har server nusxasida alohida. */
  | "rate_limit_memory"
  /** Production bazada ochiq parolli demo maktab qolgan (supabase/seed/remove_demo.sql). */
  | "demo_org_present";

export type HealthReport = {
  status: "ok" | "degraded";
  env: "ok";
  supabase: "ok" | "unreachable";
  database: "ok" | "unreachable";
  supabaseLatencyMs: number | null;
  rateLimit: "redis" | "memory";
  errorTracking: "sentry" | "off";
  warnings: HealthWarning[];
  version: string;
  checkedAt: string;
};

export type HealthInputs = {
  authOk: boolean;
  dbOk: boolean;
  latencyMs: number | null;
  redis: boolean;
  sentry: boolean;
  demoOrg: boolean;
  production: boolean;
  version: string;
  now: Date;
};

/** Sof funksiya: tekshiruv natijalaridan hisobot (unit test qilinadi). */
export function summarizeHealth(i: HealthInputs): HealthReport {
  const warnings: HealthWarning[] = [];
  if (i.production && !i.redis) warnings.push("rate_limit_memory");
  if (i.production && i.demoOrg) warnings.push("demo_org_present");
  return {
    status: i.authOk && i.dbOk ? "ok" : "degraded",
    env: "ok",
    supabase: i.authOk ? "ok" : "unreachable",
    database: i.dbOk ? "ok" : "unreachable",
    supabaseLatencyMs: i.authOk ? i.latencyMs : null,
    rateLimit: i.redis ? "redis" : "memory",
    errorTracking: i.sentry ? "sentry" : "off",
    warnings,
    version: i.version,
    checkedAt: i.now.toISOString(),
  };
}
