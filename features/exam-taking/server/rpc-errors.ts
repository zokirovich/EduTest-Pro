import "server-only";

import type { PostgrestError } from "@supabase/supabase-js";

import { ActionError } from "@/lib/actions/errors";
import { messages } from "@/lib/i18n";

const m = messages.examRoom.errors;

/** Bazadagi qoida (hint) → foydalanuvchiga tushunarli xato. Boshqasi — kutilmagan (INTERNAL). */
export function attemptRpcError(error: PostgrestError, where: string): ActionError | Error {
  switch (error.hint) {
    case "attempt_not_found":
    case "exam_not_found":
      return new ActionError("NOT_FOUND", m.notFound);
    case "exam_not_active":
      return new ActionError("BUSINESS_RULE", m.notActive);
    case "attempts_exhausted":
      return new ActionError("BUSINESS_RULE", m.attemptsExhausted);
    case "not_enough_questions":
      return new ActionError("BUSINESS_RULE", m.notEnoughQuestions);
    case "invalid_option":
    case "invalid_input":
      return new ActionError("VALIDATION", m.invalid);
    case "unauthenticated":
      return new ActionError("UNAUTHENTICATED");
    default:
      return new Error(`${where}: ${error.code} ${error.message}`);
  }
}
