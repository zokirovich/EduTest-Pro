import "server-only";

import type { AuditEntry, RequestMeta } from "@/lib/actions/create-define-action";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/**
 * Audit yozuvi service role orqali qo'shiladi: oddiy foydalanuvchilarda
 * audit_logs ga INSERT/UPDATE/DELETE huquqi yo'q (RLS + REVOKE), ya'ni ular
 * logni soxtalashtira yoki o'chira olmaydi.
 */
export async function writeAuditLog(entry: AuditEntry, meta: RequestMeta): Promise<void> {
  const admin = createSupabaseAdminClient();
  const { error } = await admin.from("audit_logs").insert({
    organization_id: entry.organizationId,
    action: entry.action,
    status: entry.status,
    actor_id: entry.actorId,
    actor_role: entry.actorRole,
    entity_type: entry.entityType,
    entity_id: entry.entityId,
    metadata: entry.metadata,
    ip: meta.ip,
    user_agent: meta.userAgent?.slice(0, 512) ?? null,
    request_id: meta.requestId,
  });
  if (error) throw new Error(`audit_logs insert: ${error.code} ${error.message}`);
}
