import "server-only";

import { after, NextResponse } from "next/server";

import { writeAuditLog } from "@/features/audit/server/write-audit-log";
import { getRequestMeta } from "@/lib/actions/define-action";
import { getSessionUser } from "@/lib/auth/session";
import { STAFF_ROLES, type SessionUser } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";
import type { Json } from "@/lib/supabase/database.types";
import { getRateLimiter } from "@/lib/rate-limit/server";

/**
 * Xodimlar (o'qituvchi/admin/owner) uchun route handler'lar (fayl yuklab berish, eksport) himoyasi (server action'lardagi tartib bilan bir xil):
 * sessiya → rol → rate limit. Rad etilsa — JSON xato (fayl emas).
 */
export async function guardStaffRoute(
  action: string,
  rule = { limit: 30, windowMs: 60_000 },
): Promise<{ ok: true; user: SessionUser } | { ok: false; response: NextResponse }> {
  const user = await getSessionUser();
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json({ error: messages.errors.UNAUTHENTICATED }, { status: 401 }),
    };
  }
  if (user.mustChangePassword || !(STAFF_ROLES as readonly string[]).includes(user.role)) {
    await auditRoute(user, action, "denied", { reason: "role" });
    return {
      ok: false,
      response: NextResponse.json({ error: messages.errors.FORBIDDEN }, { status: 403 }),
    };
  }
  const { allowed } = await getRateLimiter().check(`${action}:u:${user.id}`, rule);
  if (!allowed) {
    return {
      ok: false,
      response: NextResponse.json({ error: messages.errors.RATE_LIMITED }, { status: 429 }),
    };
  }
  return { ok: true, user };
}

export async function auditRoute(
  user: SessionUser,
  action: string,
  status: "success" | "denied" | "error",
  metadata: Record<string, Json>,
  entity: { type: string; id?: string | null } = { type: "student_export" },
) {
  const meta = await getRequestMeta();
  await writeAuditLog(
    {
      action,
      status,
      actorId: user.id,
      actorRole: user.role,
      organizationId: user.organizationId,
      entityType: entity.type,
      entityId: entity.id ?? null,
      metadata,
    },
    meta,
  ).catch((err: unknown) =>
    console.error("[route] audit log yozilmadi", { action, err: String(err) }),
  );
}

/** Fayl javobi: keshlanmaydi, brauzer yuklab oladi. */
export function fileResponse(
  body: Uint8Array | string,
  fileName: string,
  contentType: string,
): NextResponse {
  const data = typeof body === "string" ? new TextEncoder().encode(body) : body;
  return new NextResponse(data as unknown as BodyInit, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/**
 * Sahifa ko'rish auditi: so'rov ma'lumotlari (IP, user-agent) HOZIR o'qiladi, yozuvning o'zi esa
 * javob yuborilgandan keyin (`after`) — sahifa sekinlashmaydi. `headers()` ni `after()` ichida
 * chaqirib bo'lmaydi, shuning uchun meta oldindan olinadi.
 */
export async function auditAfterResponse(
  user: SessionUser,
  action: string,
  metadata: Record<string, Json>,
  entity: { type: string; id?: string | null },
): Promise<void> {
  const meta = await getRequestMeta();
  after(() =>
    writeAuditLog(
      {
        action,
        status: "success",
        actorId: user.id,
        actorRole: user.role,
        organizationId: user.organizationId,
        entityType: entity.type,
        entityId: entity.id ?? null,
        metadata,
      },
      meta,
    ).catch((err: unknown) =>
      console.error("[route] audit log yozilmadi", { action, err: String(err) }),
    ),
  );
}
