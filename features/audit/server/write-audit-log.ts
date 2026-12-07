import "server-only";

import type { AuditEntry, RequestMeta } from "@/lib/actions/create-define-action";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isTransientPgResult, retryTransient } from "@/lib/supabase/transient";

/**
 * Audit yozuvi service role orqali qo'shiladi: oddiy foydalanuvchilarda
 * audit_logs ga INSERT/UPDATE/DELETE huquqi yo'q (RLS + REVOKE), ya'ni ular
 * logni soxtalashtira yoki o'chira olmaydi.
 *
 * Tarmoq uzilishiga chidamli: ID oldindan yaratiladi (idempotentlik kaliti), vaqtinchalik xatoda
 * qayta yoziladi; oldingi urinish yozib ulgurgan bo'lsa, takror "23505" beradi — bu muvaffaqiyat
 * (yozuv ikki marta tushmaydi).
 */
export async function writeAuditLog(entry: AuditEntry, meta: RequestMeta): Promise<void> {
  const admin = createSupabaseAdminClient();
  const row = {
    id: crypto.randomUUID(),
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
  };
  const { result, uncertain } = await retryTransient(
    () => admin.from("audit_logs").insert(row),
    isTransientPgResult,
  );
  const { error } = result;
  if (!error || (uncertain && error.code === "23505")) return;
  throw new Error(`audit_logs insert: ${error.code} ${error.message}`);
}
