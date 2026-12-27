import type { z } from "zod";

import type { Role, SessionUser } from "@/lib/auth/types";
import { isServiceUnavailableError } from "@/lib/errors/unavailable";
import { messages } from "@/lib/i18n";
import type { Json } from "@/lib/supabase/database.types";
import type { RateLimitRule } from "@/lib/rate-limit";

import { ActionError, failure, type ActionResult, type FieldErrors } from "./errors";

/* ------------------------------------------------------------------ */
/* Turlar                                                              */
/* ------------------------------------------------------------------ */

export type AuditEntry = {
  organizationId: string | null;
  action: string;
  status: "success" | "denied" | "error";
  actorId: string | null;
  actorRole: Role | null;
  entityType: string | null;
  entityId: string | null;
  metadata: Record<string, Json>;
};

export type RequestMeta = { ip: string | null; userAgent: string | null; requestId: string };

/** Tashqi bog'liqliklar — testda soxta, ishda haqiqiy (server.ts) beriladi. */
export type ActionDeps = {
  getSession: () => Promise<SessionUser | null>;
  getRequestMeta: () => Promise<RequestMeta>;
  writeAudit: (entry: AuditEntry, meta: RequestMeta) => Promise<void>;
  checkRateLimit: (key: string, rule: RateLimitRule) => Promise<boolean>;
  logError: (message: string, context: Record<string, unknown>) => void;
};

type AuthMode = "required" | "public";

type UserFor<A extends AuthMode> = A extends "public" ? SessionUser | null : SessionUser;

export type ActionContext<TInput, A extends AuthMode> = {
  input: TInput;
  user: UserFor<A>;
  meta: RequestMeta;
};

export type ActionConfig<TSchema extends z.ZodType, TOutput, A extends AuthMode> = {
  /** Audit logdagi amal nomi, masalan "exam.create". */
  name: string;
  /** "required" (standart): sessiya shart. "public": login kabi ochiq amallar. */
  auth?: A;
  /** Ruxsat etilgan rollar (auth: "required" bo'lsa majburiy). */
  roles: A extends "public" ? readonly Role[] | undefined : readonly Role[];
  input: TSchema;
  /** Masalan { limit: 5, windowMs: 60_000 }. Kalit: amal nomi + foydalanuvchi/IP. */
  rateLimit?: RateLimitRule;
  /** Muvaffaqiyatli natijani audit logga yozish sozlamalari. false — yozmaslik (faqat o'qish amallari). */
  audit:
    | false
    | {
        entityType: string;
        // TOutput faqat handler natijasidan aniqlanadi. MUHIM: obyektda `handler`ni
        // `audit`dan OLDIN yozing — TypeScript funksiyalarni chapdan o'ngga qayta ishlaydi.
        entityId?: (input: z.output<TSchema>, output: NoInfer<TOutput>) => string | null;
        metadata?: (input: z.output<TSchema>, output: NoInfer<TOutput>) => Record<string, Json>;
      };
  /** Biznes qoidalari va mutatsiya. Rad etish uchun `throw new ActionError(...)`. */
  handler: (ctx: ActionContext<z.output<TSchema>, A>) => Promise<TOutput>;
};

/* ------------------------------------------------------------------ */
/* Yordamchilar                                                        */
/* ------------------------------------------------------------------ */

function zodFieldErrors(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "_form";
    (out[key] ??= []).push(issue.message);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Fabrika                                                             */
/* ------------------------------------------------------------------ */

/**
 * Har bir server mutatsiyasi shu wrapper orqali o'tadi. Qat'iy tartib:
 *   1. sessiya   → yo'q bo'lsa UNAUTHENTICATED
 *   2. rol       → mos kelmasa FORBIDDEN (audit: denied)
 *   3. rate limit→ oshsa RATE_LIMITED
 *   4. Zod       → noto'g'ri bo'lsa VALIDATION (maydon xatolari bilan)
 *   5. handler   → biznes qoida + mutatsiya (ActionError → foydalanuvchi xabari)
 *   6. audit     → muvaffaqiyat (yoki kutilmagan xato) yoziladi
 * Kutilmagan xatolar tafsiloti mijozga yuborilmaydi — faqat umumiy INTERNAL xabar.
 */
export function createDefineAction(deps: ActionDeps) {
  return function defineAction<TSchema extends z.ZodType, TOutput, A extends AuthMode = "required">(
    config: ActionConfig<TSchema, TOutput, A>,
  ): (rawInput: z.input<TSchema>) => Promise<ActionResult<TOutput>> {
    const authMode: AuthMode = config.auth ?? "required";
    if (authMode === "required" && (!config.roles || config.roles.length === 0)) {
      throw new Error(
        `defineAction("${config.name}"): auth "required" uchun roles bo'sh bo'lmasligi kerak`,
      );
    }

    return async (rawInput) => {
      const meta = await deps.getRequestMeta();
      let user: SessionUser | null = null;

      const audit = (
        entry: Omit<AuditEntry, "action" | "actorId" | "actorRole" | "organizationId">,
      ) =>
        deps
          .writeAudit(
            {
              action: config.name,
              organizationId: user?.organizationId ?? null,
              actorId: user?.id ?? null,
              actorRole: user?.role ?? null,
              ...entry,
            },
            meta,
          )
          .catch((err: unknown) =>
            deps.logError("audit log yozilmadi", { action: config.name, err: String(err) }),
          );

      try {
        // 1. Sessiya
        user = await deps.getSession();
        if (authMode === "required" && !user) return failure("UNAUTHENTICATED");

        // 2. Rol
        if (user && config.roles && config.roles.length > 0 && !config.roles.includes(user.role)) {
          await audit({
            status: "denied",
            entityType: null,
            entityId: null,
            metadata: { reason: "role" },
          });
          return failure("FORBIDDEN");
        }
        if (!user && authMode === "required") return failure("UNAUTHENTICATED");

        // 3. Rate limit
        if (config.rateLimit) {
          const subject = user ? `u:${user.id}` : `ip:${meta.ip ?? "unknown"}`;
          const allowed = await deps.checkRateLimit(`${config.name}:${subject}`, config.rateLimit);
          if (!allowed) {
            await audit({
              status: "denied",
              entityType: null,
              entityId: null,
              metadata: { reason: "rate_limit" },
            });
            return failure("RATE_LIMITED");
          }
        }

        // 4. Zod validatsiya
        const parsed = await config.input.safeParseAsync(rawInput);
        if (!parsed.success) {
          return failure("VALIDATION", undefined, zodFieldErrors(parsed.error));
        }

        // 5. Biznes qoida + mutatsiya
        const output = await config.handler({
          input: parsed.data,
          user: user as UserFor<A>,
          meta,
        });

        // 6. Audit
        if (config.audit) {
          await audit({
            status: "success",
            entityType: config.audit.entityType,
            entityId: config.audit.entityId?.(parsed.data, output) ?? null,
            metadata: config.audit.metadata?.(parsed.data, output) ?? {},
          });
        }

        return { ok: true, data: output };
      } catch (err) {
        if (err instanceof ActionError) {
          if (err.code === "FORBIDDEN") {
            await audit({
              status: "denied",
              entityType: null,
              entityId: null,
              metadata: { reason: "rule" },
            });
          }
          return failure(err.code, err.message, err.fieldErrors);
        }
        // Supabase javob bermadi (tarmoq/shlyuz): "aloqa yo'q" — "kirmagan" yoki umumiy xato emas.
        // Audit yozilmaydi: baza o'zi javob bermayapti.
        if (isServiceUnavailableError(err)) {
          deps.logError("action: Supabase bilan aloqa yo'q", {
            action: config.name,
            requestId: meta.requestId,
          });
          return failure("INTERNAL", messages.errors.unavailable);
        }
        // Next.js redirect()/notFound() maxsus xatolarini yutib yubormaymiz.
        if (isNextControlFlowError(err)) throw err;

        deps.logError("action kutilmagan xato", {
          action: config.name,
          requestId: meta.requestId,
          err: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
        });
        await audit({
          status: "error",
          entityType: config.audit ? config.audit.entityType : null,
          entityId: null,
          metadata: { requestId: meta.requestId },
        });
        return failure("INTERNAL");
      }
    };
  };
}

function isNextControlFlowError(err: unknown): boolean {
  if (typeof err !== "object" || err === null || !("digest" in err)) return false;
  const digest = (err as { digest: unknown }).digest;
  return (
    typeof digest === "string" &&
    (digest.startsWith("NEXT_REDIRECT") ||
      digest.startsWith("NEXT_HTTP_ERROR_FALLBACK") ||
      digest === "NEXT_NOT_FOUND")
  );
}
