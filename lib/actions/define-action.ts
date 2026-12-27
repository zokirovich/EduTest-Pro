import "server-only";

import { headers } from "next/headers";

import { writeAuditLog } from "@/features/audit/server/write-audit-log";
import { getSessionUser } from "@/lib/auth/session";
import { secureToken } from "@/lib/crypto-random";
import { serverEnv } from "@/lib/env/server";
import { ipSource, resolveClientIp } from "@/lib/http/client-ip";
import { log } from "@/lib/log";
import { getRateLimiter } from "@/lib/rate-limit/server";

import { createDefineAction, type RequestMeta } from "./create-define-action";

let warnedUnverifiedIp = false;

/**
 * So'rov ma'lumoti (audit va rate limit uchun). IP ishonchli manbadan olinadi — lib/http/client-ip.ts.
 */
export async function getRequestMeta(): Promise<RequestMeta> {
  const h = await headers();
  const config = {
    trustedHeader: serverEnv().TRUSTED_IP_HEADER,
    onVercel: process.env.VERCEL === "1",
  };
  if (
    !warnedUnverifiedIp &&
    process.env.NODE_ENV === "production" &&
    ipSource(config) === "forwarded-unverified"
  ) {
    warnedUnverifiedIp = true;
    log.warn("security.ip_unverified", {
      note: "IP manzil x-forwarded-for dan olinmoqda — mijoz uni soxtalashtirishi mumkin. Vercel'dan tashqarida TRUSTED_IP_HEADER ni sozlang.",
    });
  }
  const ip = resolveClientIp(h, config);
  return {
    ip,
    userAgent: h.get("user-agent"),
    requestId: h.get("x-vercel-id") ?? h.get("x-request-id") ?? secureToken(16),
  };
}

/**
 * Loyihadagi barcha Server Action'lar uchun yagona wrapper.
 *
 * @example
 * "use server";
 * export const createClass = defineAction({
 *   name: "class.create",
 *   roles: ["admin", "teacher"],
 *   input: z.object({ name: z.string().trim().min(1).max(100) }),
 *   rateLimit: { limit: 20, windowMs: 60_000 },
 *   handler: async ({ input, user }) => { ... return { id }; },
 *   // audit har doim handler'dan KEYIN (aks holda `out` tipi unknown bo'ladi)
 *   audit: { entityType: "class", entityId: (_i, out) => out.id },
 * });
 */
export const defineAction = createDefineAction({
  getSession: getSessionUser,
  getRequestMeta,
  writeAudit: writeAuditLog,
  checkRateLimit: async (key, rule) => (await getRateLimiter().check(key, rule)).allowed,
  logError: (message, context) => log.error("action.error", { message, ...context }),
});

/** Sinonim: `withAuth({...})` — `defineAction` bilan bir xil. */
export const withAuth = defineAction;

export { ActionError } from "./errors";
export type { ActionResult } from "./errors";
