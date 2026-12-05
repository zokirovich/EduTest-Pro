import "server-only";

import { publicEnv } from "@/lib/env/public";

export type HealthReport = {
  status: "ok" | "degraded";
  env: "ok";
  supabase: "ok" | "unreachable";
  supabaseLatencyMs: number | null;
  checkedAt: string;
};

/**
 * Supabase Auth health endpointini tekshiradi (faqat anon kalit bilan; maxfiy ma'lumot qaytarmaydi).
 * Env noto'g'ri bo'lsa bu yerga yetib kelinmaydi — server umuman ishga tushmaydi.
 */
export async function checkHealth(): Promise<HealthReport> {
  const env = publicEnv();
  const started = Date.now();
  let supabase: HealthReport["supabase"] = "unreachable";
  let latency: number | null = null;

  try {
    const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/health`, {
      headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY },
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok) {
      supabase = "ok";
      latency = Date.now() - started;
    }
  } catch {
    supabase = "unreachable";
  }

  return {
    status: supabase === "ok" ? "ok" : "degraded",
    env: "ok",
    supabase,
    supabaseLatencyMs: latency,
    checkedAt: new Date().toISOString(),
  };
}
