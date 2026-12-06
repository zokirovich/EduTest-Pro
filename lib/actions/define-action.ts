import "server-only";

import { headers } from "next/headers";

import { writeAuditLog } from "@/features/audit/server/write-audit-log";
import { getSessionUser } from "@/lib/auth/session";
import { secureToken } from "@/lib/crypto-random";
import { getRateLimiter } from "@/lib/rate-limit/server";

import { createDefineAction, type RequestMeta } from "./create-define-action";

export async function getRequestMeta(): Promise<RequestMeta> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim() || h.get("x-real-ip") || null;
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
  logError: (message, context) => console.error(`[action] ${message}`, context),
});

/** Sinonim: `withAuth({...})` — `defineAction` bilan bir xil. */
export const withAuth = defineAction;

export { ActionError } from "./errors";
export type { ActionResult } from "./errors";
