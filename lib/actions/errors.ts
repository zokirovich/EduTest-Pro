import { messages } from "@/lib/i18n";

export type ActionErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "VALIDATION"
  | "RATE_LIMITED"
  | "NOT_FOUND"
  | "CONFLICT"
  | "BUSINESS_RULE"
  | "INTERNAL";

export type FieldErrors = Record<string, string[]>;

/**
 * Handler ichida biznes qoidasi buzilganda tashlanadi:
 *   throw new ActionError("BUSINESS_RULE", "Imtihon allaqachon boshlangan");
 * Xabar foydalanuvchiga ko'rsatiladi, shuning uchun o'zbek tilida va maxfiy ma'lumotsiz yozing.
 */
export class ActionError extends Error {
  constructor(
    public readonly code: ActionErrorCode,
    message?: string,
    public readonly fieldErrors?: FieldErrors,
  ) {
    super(message ?? messages.errors[code]);
    this.name = "ActionError";
  }
}

export type ActionFailure = {
  ok: false;
  error: { code: ActionErrorCode; message: string; fieldErrors?: FieldErrors };
};
export type ActionSuccess<T> = { ok: true; data: T };
export type ActionResult<T> = ActionSuccess<T> | ActionFailure;

export function failure(
  code: ActionErrorCode,
  message?: string,
  fieldErrors?: FieldErrors,
): ActionFailure {
  return {
    ok: false,
    error: {
      code,
      message: message ?? messages.errors[code],
      ...(fieldErrors ? { fieldErrors } : {}),
    },
  };
}
