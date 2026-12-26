import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";

import { AUDIT_PAGE_SIZE, auditListSchema, type AuditList, type AuditParams } from "../schemas";

/**
 * Audit jurnali — foydalanuvchining O'Z sessiyasi bilan. Bazadagi public.teacher_audit_log
 * o'qituvchiga faqat o'ziga tegishli yozuvlarni, admin/egaga — tashkilotnikini qaytaradi.
 */
export async function listAuditLog(params: AuditParams): Promise<AuditList> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("teacher_audit_log", {
    p_params: {
      q: params.q ?? null,
      category: params.category ?? "all",
      status: params.status ?? "all",
      from: params.from ?? null,
      to: params.to ?? null,
      page: params.page ?? 1,
      pageSize: AUDIT_PAGE_SIZE,
    },
  });
  if (error) throw new Error(`teacher_audit_log: ${error.code} ${error.message}`);
  return auditListSchema.parse(data);
}
