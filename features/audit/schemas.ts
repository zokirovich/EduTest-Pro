import { z } from "zod";

/*
 * Audit jurnali sahifasi: URL parametrlari (qo'lda o'zgartirilsa ham sahifa yiqilmaydi — noto'g'ri
 * qiymat standartga tushadi) va bazadagi public.teacher_audit_log javobi uchun sxemalar.
 */

export const AUDIT_CATEGORIES = [
  "all",
  "auth",
  "attempt",
  "exam",
  "results",
  "questions",
  "roster",
  "other",
] as const;
export type AuditCategory = (typeof AUDIT_CATEGORIES)[number];

export const AUDIT_STATUSES = ["all", "success", "denied", "error"] as const;
export type AuditStatus = (typeof AUDIT_STATUSES)[number];

export const AUDIT_PAGE_SIZE = 50;

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)));

export const auditParamsSchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  category: z.enum(AUDIT_CATEGORIES).optional().catch(undefined),
  status: z.enum(AUDIT_STATUSES).optional().catch(undefined),
  from: isoDate.optional().catch(undefined),
  to: isoDate.optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(100_000).optional().catch(undefined),
});
export type AuditParams = z.output<typeof auditParamsSchema>;

/** URL'ga qaytarish (bo'sh/standart qiymatlar tashlanadi). */
export function auditParamsToQuery(p: AuditParams): Record<string, string | undefined> {
  return {
    q: p.q || undefined,
    category: p.category && p.category !== "all" ? p.category : undefined,
    status: p.status && p.status !== "all" ? p.status : undefined,
    from: p.from,
    to: p.to,
  };
}

export function hasAuditFilters(p: AuditParams): boolean {
  const q = auditParamsToQuery(p);
  return Object.values(q).some(Boolean);
}

const roleSchema = z.enum(["owner", "admin", "teacher", "student"]);

export const auditRowSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  action: z.string(),
  category: z.enum(AUDIT_CATEGORIES),
  status: z.enum(["success", "denied", "error"]),
  actorId: z.string().nullable(),
  actorName: z.string().nullable(),
  actorLogin: z.string().nullable(),
  actorRole: roleSchema.nullable(),
  isMe: z.boolean().nullable(),
  entityType: z.string().nullable(),
  entityId: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()).nullable(),
  ip: z.string().nullable(),
});
export type AuditRow = z.output<typeof auditRowSchema>;

export const auditListSchema = z.object({
  page: z.number(),
  pageSize: z.number(),
  total: z.number(),
  isAdmin: z.boolean(),
  rows: z.array(auditRowSchema),
});
export type AuditList = z.output<typeof auditListSchema>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Obyektga havola (faqat ma'lum turlar va haqiqiy uuid uchun; aks holda null). */
export function auditEntityHref(entityType: string | null, entityId: string | null): string | null {
  if (!entityType || !entityId || !UUID_RE.test(entityId)) return null;
  switch (entityType) {
    case "exam":
      return `/teacher/exams/${entityId}`;
    case "exam_attempt":
      return `/teacher/results/${entityId}`;
    case "question_bank":
      return `/teacher/banks/${entityId}`;
    case "profile":
      return `/teacher/students/${entityId}`;
    default:
      return null;
  }
}
