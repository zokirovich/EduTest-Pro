import "server-only";

import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/**
 * Brute-force himoyasi (Postgres: public.auth_throttle).
 *  - Login/email bo'yicha: 15 daqiqa ichida 5 ta xato → 15 daqiqa blok.
 *  - IP bo'yicha: 15 daqiqa ichida 30 ta xato → 15 daqiqa blok (ko'p hisobni sinab ko'rishga qarshi).
 * Blok vaqtida TO'G'RI parol ham qabul qilinmaydi.
 * Xatolikda "yopiq" ishlaydi (fail-closed): hisoblagich ishlamasa kirishga ruxsat berilmaydi.
 */
export const LOGIN_MAX_FAILURES = 5;
export const IP_MAX_FAILURES = 30;
export const THROTTLE_WINDOW_SECONDS = 15 * 60;
export const THROTTLE_LOCK_SECONDS = 15 * 60;

export async function getActiveLock(keys: string[]): Promise<Date | null> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc("auth_throttle_status", { p_keys: keys });
  if (error) throw new Error(`auth_throttle_status: ${error.code} ${error.message}`);
  return data ? new Date(data) : null;
}

export async function registerFailure(idKey: string, ipKey: string): Promise<Date | null> {
  const admin = createSupabaseAdminClient();
  const [byId, byIp] = await Promise.all([
    admin.rpc("auth_throttle_hit", {
      p_key: idKey,
      p_max: LOGIN_MAX_FAILURES,
      p_window_seconds: THROTTLE_WINDOW_SECONDS,
      p_lock_seconds: THROTTLE_LOCK_SECONDS,
    }),
    admin.rpc("auth_throttle_hit", {
      p_key: ipKey,
      p_max: IP_MAX_FAILURES,
      p_window_seconds: THROTTLE_WINDOW_SECONDS,
      p_lock_seconds: THROTTLE_LOCK_SECONDS,
    }),
  ]);
  if (byId.error) throw new Error(`auth_throttle_hit: ${byId.error.code} ${byId.error.message}`);
  if (byIp.error) throw new Error(`auth_throttle_hit: ${byIp.error.code} ${byIp.error.message}`);

  const locks = [byId.data, byIp.data]
    .filter((v): v is string => Boolean(v))
    .map((v) => new Date(v));
  if (locks.length === 0) return null;
  return new Date(Math.max(...locks.map((d) => d.getTime())));
}

export async function clearFailures(idKey: string): Promise<void> {
  const admin = createSupabaseAdminClient();
  const { error } = await admin.rpc("auth_throttle_reset", { p_key: idKey });
  if (error) throw new Error(`auth_throttle_reset: ${error.code} ${error.message}`);
}

/** Blok tugashiga qolgan daqiqalar (kamida 1). */
export function minutesUntil(date: Date, now: Date = new Date()): number {
  return Math.max(1, Math.ceil((date.getTime() - now.getTime()) / 60_000));
}
