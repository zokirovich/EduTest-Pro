"use server";

import { clearFailures } from "@/features/auth/server/throttle";
import {
  resetStudentPasswordSchema,
  type ResetStudentPasswordInput,
} from "@/features/auth/schemas";
import { ActionError, defineAction, type ActionResult } from "@/lib/actions/define-action";
import { STAFF_ROLES } from "@/lib/auth/types";
import { secureReadableCode } from "@/lib/crypto-random";
import { messages } from "@/lib/i18n";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const m = messages.teacher;

/** Vaqtinchalik parol: 10 belgi, kamida bitta harf va bitta raqam, chalkash belgilarsiz. */
function temporaryPassword(): string {
  for (;;) {
    const p = secureReadableCode(10);
    if (/\d/.test(p) && /[A-Za-z]/.test(p)) return p;
  }
}

/**
 * O'qituvchi o'quvchi parolini tiklaydi.
 * Tartib: sessiya → rol (teacher/admin/owner) → Zod → biznes qoida → audit (defineAction).
 * Biznes qoida RLS orqali: o'qituvchi faqat o'z sinfidagi o'quvchini "ko'radi"; admin — butun tashkilotni.
 * Service role faqat tekshiruvdan keyin, serverda ishlatiladi. Parol audit logga yozilmaydi.
 */
const resetStudentPassword = defineAction({
  name: "users.reset_student_password",
  roles: STAFF_ROLES,
  input: resetStudentPasswordSchema,
  rateLimit: { limit: 30, windowMs: 10 * 60_000 },
  handler: async ({ input, user }) => {
    const supabase = await createSupabaseServerClient();

    // RLS: ko'rinmasa — ruxsat yo'q (yoki mavjud emas). Ikkalasiga bir xil javob.
    const { data: student } = await supabase
      .from("profiles")
      .select("id, full_name, login, organization_id, is_active, deleted_at")
      .eq("id", input.studentId)
      .maybeSingle();
    if (!student || student.deleted_at || student.organization_id !== user.organizationId) {
      throw new ActionError("NOT_FOUND", m.studentNotFound);
    }

    const { data: member } = await supabase
      .from("organization_members")
      .select("role")
      .eq("user_id", student.id)
      .eq("organization_id", user.organizationId)
      .maybeSingle();
    if (member?.role !== "student") {
      throw new ActionError("FORBIDDEN", m.onlyStudents);
    }

    const tempPassword = temporaryPassword();
    const admin = createSupabaseAdminClient();

    const { error: authError } = await admin.auth.admin.updateUserById(student.id, {
      password: tempPassword,
    });
    if (authError) throw new Error(`updateUserById: ${authError.code ?? authError.message}`);

    const { error: flagError } = await admin
      .from("profiles")
      .update({ must_change_password: true })
      .eq("id", student.id);
    if (flagError) throw new Error(`profiles update: ${flagError.code}`);

    // Bloklangan bo'lsa ham o'quvchi yangi parol bilan darhol kira olsin.
    const { data: org } = await admin
      .from("organizations")
      .select("slug")
      .eq("id", user.organizationId)
      .single();
    if (org) await clearFailures(`id:${student.login}@${org.slug}`);

    return {
      studentId: student.id,
      fullName: student.full_name,
      login: student.login,
      orgSlug: org?.slug ?? "",
      tempPassword,
    };
  },
  audit: {
    entityType: "profile",
    entityId: (input) => input.studentId,
    metadata: (_input, out) => ({ login: out.login }),
  },
});

export type ResetStudentPasswordState = ActionResult<{
  studentId: string;
  fullName: string;
  login: string;
  orgSlug: string;
  tempPassword: string;
}>;

export async function resetStudentPasswordAction(
  input: ResetStudentPasswordInput,
): Promise<ResetStudentPasswordState> {
  return resetStudentPassword(input);
}
