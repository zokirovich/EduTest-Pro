"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { writeAuditLog } from "@/features/audit/server/write-audit-log";
import { ActionError, defineAction, type ActionResult } from "@/lib/actions/define-action";
import {
  ipThrottleKey,
  parseIdentifier,
  syntheticEmail,
  type IdentifierError,
} from "@/lib/auth/identifier";
import { passwordContainsIdentity } from "@/lib/auth/password";
import { LOGIN_PATH, postLoginRedirect, ROLE_HOME } from "@/lib/auth/routes";
import { signInWithRetry } from "@/lib/auth/sign-in";
import { ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

import {
  changePasswordSchema,
  loginSchema,
  registerSchema,
  type ChangePasswordInput,
  type LoginInput,
  type RegisterInput,
} from "./schemas";
import { clearFailures, getActiveLock, minutesUntil, registerFailure } from "./server/throttle";

const m = messages.auth;

const IDENTIFIER_ERRORS: Record<IdentifierError, { field: string; message: string }> = {
  ORG_REQUIRED: { field: "orgSlug", message: m.errors.orgRequired },
  INVALID_LOGIN: { field: "identifier", message: m.errors.invalidLogin },
  INVALID_ORG: { field: "orgSlug", message: m.errors.invalidOrg },
  INVALID_EMAIL: { field: "identifier", message: m.errors.invalidEmail },
};

function lockedMessage(until: Date): string {
  return m.errors.locked.replace("{minutes}", String(minutesUntil(until)));
}

function formToObject(formData: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") out[key] = value;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Kirish                                                              */
/* ------------------------------------------------------------------ */

const login = defineAction({
  name: "auth.login",
  auth: "public",
  roles: undefined,
  input: loginSchema,
  // Umumiy portlash himoyasi (bitta IP'dan); asosiy brute-force himoyasi — auth_throttle.
  rateLimit: { limit: 30, windowMs: 60_000 },
  handler: async ({ input, meta }) => {
    const parsed = parseIdentifier(input.identifier, input.orgSlug);
    if ("error" in parsed) {
      const e = IDENTIFIER_ERRORS[parsed.error];
      throw new ActionError("VALIDATION", e.message, { [e.field]: [e.message] });
    }

    const idKey = parsed.throttleKey;
    const ipKey = ipThrottleKey(meta.ip);
    const auditBase = {
      action: "auth.login",
      actorId: null,
      actorRole: null,
      organizationId: null,
      entityType: "session",
      entityId: null,
    } as const;

    // 1. Blok bormi? Blok vaqtida to'g'ri parol ham qabul qilinmaydi.
    const lock = await getActiveLock([idKey, ipKey]);
    if (lock) {
      await writeAuditLog(
        { ...auditBase, status: "denied", metadata: { reason: "locked", key: idKey } },
        meta,
      ).catch(() => undefined);
      throw new ActionError("RATE_LIMITED", lockedMessage(lock));
    }

    // 2. Login → auth email (faqat server biladi). Topilmasa ham Supabase'ga so'rov yuboriladi:
    //    javob vaqti va xabari "foydalanuvchi bor/yo'q"ni oshkor qilmasin.
    let email: string;
    if (parsed.kind === "email") {
      email = parsed.email;
    } else {
      const admin = createSupabaseAdminClient();
      const { data, error } = await admin.rpc("resolve_login_email", {
        p_org_slug: parsed.orgSlug,
        p_login: parsed.login,
      });
      if (error) throw new Error(`resolve_login_email: ${error.code || error.message}`);
      email = data ?? syntheticEmail(parsed.login, parsed.orgSlug);
    }

    // 3. Supabase Auth
    const supabase = await createSupabaseServerClient();
    const signIn = await signInWithRetry<{ id: string }>(() =>
      supabase.auth.signInWithPassword({ email, password: input.password }),
    );

    // Tarmoq/shlyuz xatosi — noto'g'ri parol EMAS: urinish sanalmaydi, hisob bloklanmaydi.
    if (signIn.kind === "unavailable") {
      await writeAuditLog(
        {
          ...auditBase,
          status: "error",
          metadata: { reason: "auth_unavailable", key: idKey, attempts: signIn.attempts },
        },
        meta,
      ).catch(() => undefined);
      throw new ActionError("INTERNAL", m.errors.authUnavailable);
    }

    // Supabase'ning o'z limiti oshdi (masalan, butun sinf bir vaqtda kirmoqda) — ham sanalmaydi.
    if (signIn.kind === "busy") {
      await writeAuditLog(
        {
          ...auditBase,
          status: "error",
          metadata: { reason: "auth_rate_limited", key: idKey, attempts: signIn.attempts },
        },
        meta,
      ).catch(() => undefined);
      throw new ActionError("RATE_LIMITED", m.errors.authBusy);
    }

    if (signIn.kind === "invalid") {
      const lockedUntil = await registerFailure(idKey, ipKey);
      await writeAuditLog(
        {
          ...auditBase,
          status: "denied",
          metadata: { reason: "invalid_credentials", key: idKey, locked: Boolean(lockedUntil) },
        },
        meta,
      ).catch(() => undefined);
      if (lockedUntil) throw new ActionError("RATE_LIMITED", lockedMessage(lockedUntil));
      throw new ActionError("UNAUTHENTICATED", m.errors.invalidCredentials);
    }

    // 4. Profil va rol (RLS ostida, foydalanuvchining o'z qatorlari)
    const userId = signIn.user.id;
    const { data: profile } = await supabase
      .from("profiles")
      .select("organization_id, is_active, must_change_password, deleted_at")
      .eq("id", userId)
      .maybeSingle();
    const { data: member } = profile
      ? await supabase
          .from("organization_members")
          .select("role, is_active")
          .eq("user_id", userId)
          .eq("organization_id", profile.organization_id)
          .maybeSingle()
      : { data: null };

    if (!profile || !profile.is_active || profile.deleted_at || !member?.is_active) {
      await supabase.auth.signOut();
      await writeAuditLog(
        { ...auditBase, actorId: userId, status: "denied", metadata: { reason: "inactive" } },
        meta,
      ).catch(() => undefined);
      throw new ActionError("FORBIDDEN", m.errors.inactive);
    }

    await clearFailures(idKey);
    await writeAuditLog(
      {
        ...auditBase,
        actorId: userId,
        actorRole: member.role,
        organizationId: profile.organization_id,
        status: "success",
        metadata: { method: parsed.kind },
      },
      meta,
    ).catch(() => undefined);

    return {
      redirectTo: postLoginRedirect(
        { role: member.role, mustChangePassword: profile.must_change_password },
        input.next,
      ),
    };
  },
  audit: false,
});

export type LoginState = ActionResult<{ redirectTo: string }> | null;

export async function loginFormAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const res = await login(formToObject(formData) as LoginInput);
  if (res.ok) redirect(res.data.redirectTo);
  return res;
}

/* ------------------------------------------------------------------ */
/* O'qituvchi ro'yxatdan o'tishi (tashkilot yaratish)                   */
/* ------------------------------------------------------------------ */

const register = defineAction({
  name: "auth.register",
  auth: "public",
  roles: undefined,
  input: registerSchema,
  rateLimit: { limit: 5, windowMs: 10 * 60_000 },
  handler: async ({ input, meta }) => {
    const admin = createSupabaseAdminClient();

    const { data: taken } = await admin
      .from("organizations")
      .select("id")
      .eq("slug", input.orgSlug)
      .maybeSingle();
    if (taken) {
      throw new ActionError("VALIDATION", m.errors.orgSlugTaken, {
        orgSlug: [m.errors.orgSlugTaken],
      });
    }

    // 1. Auth foydalanuvchisi (email tasdiqlangan deb belgilanadi — SMTP keyingi bosqichda)
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email: input.email,
      password: input.password,
      email_confirm: true,
      user_metadata: { full_name: input.fullName },
    });
    if (createError || !created.user) {
      const exists =
        createError?.code === "email_exists" || /already/i.test(createError?.message ?? "");
      if (exists) {
        throw new ActionError("VALIDATION", m.errors.emailTaken, { email: [m.errors.emailTaken] });
      }
      throw new Error(`createUser: ${createError?.code || createError?.message || "unknown"}`);
    }
    const userId = created.user.id;

    // 2. Tashkilot + profil + owner (bitta tranzaksiyada). Xato bo'lsa auth foydalanuvchisi o'chiriladi.
    const { data: orgId, error: regError } = await admin.rpc("register_organization", {
      p_user_id: userId,
      p_org_name: input.orgName,
      p_org_slug: input.orgSlug,
      p_full_name: input.fullName,
      p_login: input.login,
    });
    if (regError || !orgId) {
      await admin.auth.admin.deleteUser(userId);
      if (regError?.code === "23505") {
        throw new ActionError("VALIDATION", m.errors.orgSlugTaken, {
          orgSlug: [m.errors.orgSlugTaken],
        });
      }
      throw new Error(`register_organization: ${regError?.code || regError?.message || "unknown"}`);
    }

    // 3. Darhol tizimga kiritish
    const supabase = await createSupabaseServerClient();
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: input.email,
      password: input.password,
    });

    await writeAuditLog(
      {
        action: "auth.register",
        status: "success",
        actorId: userId,
        actorRole: "owner",
        organizationId: orgId,
        entityType: "organization",
        entityId: orgId,
        metadata: { slug: input.orgSlug },
      },
      meta,
    ).catch(() => undefined);

    return { redirectTo: signInError ? LOGIN_PATH : ROLE_HOME.owner };
  },
  audit: false,
});

export type RegisterState = ActionResult<{ redirectTo: string }> | null;

export async function registerFormAction(
  _prev: RegisterState,
  formData: FormData,
): Promise<RegisterState> {
  const res = await register(formToObject(formData) as RegisterInput);
  if (res.ok) redirect(res.data.redirectTo);
  return res;
}

/* ------------------------------------------------------------------ */
/* Parolni almashtirish                                                */
/* ------------------------------------------------------------------ */

const changePassword = defineAction({
  name: "auth.change_password",
  roles: ROLES,
  input: changePasswordSchema,
  rateLimit: { limit: 10, windowMs: 10 * 60_000 },
  handler: async ({ input, user, meta }) => {
    if (passwordContainsIdentity(input.newPassword, user.login)) {
      throw new ActionError("VALIDATION", m.errors.passwordHasLogin, {
        newPassword: [m.errors.passwordHasLogin],
      });
    }
    if (!user.email) throw new Error("Foydalanuvchida auth email yo'q");
    const email = user.email;

    const idKey = `id:${email}`;
    const lock = await getActiveLock([idKey]);
    if (lock) throw new ActionError("RATE_LIMITED", lockedMessage(lock));

    // Joriy parolni qayta tekshirish (sessiya o'g'irlangan bo'lsa ham parolni almashtirib bo'lmasin)
    const supabase = await createSupabaseServerClient();
    const verify = await signInWithRetry<{ id: string }>(() =>
      supabase.auth.signInWithPassword({ email, password: input.currentPassword }),
    );
    if (verify.kind === "unavailable") throw new ActionError("INTERNAL", m.errors.authUnavailable);
    if (verify.kind === "busy") throw new ActionError("RATE_LIMITED", m.errors.authBusy);
    if (verify.kind === "invalid") {
      const lockedUntil = await registerFailure(idKey, ipThrottleKey(meta.ip));
      if (lockedUntil) throw new ActionError("RATE_LIMITED", lockedMessage(lockedUntil));
      throw new ActionError("VALIDATION", m.errors.currentPasswordWrong, {
        currentPassword: [m.errors.currentPasswordWrong],
      });
    }

    const { error: updateError } = await supabase.auth.updateUser({ password: input.newPassword });
    if (updateError) {
      if (updateError.code === "same_password") {
        throw new ActionError("VALIDATION", m.errors.samePassword, {
          newPassword: [m.errors.samePassword],
        });
      }
      if (updateError.code === "weak_password") {
        throw new ActionError("VALIDATION", m.errors.weakPassword, {
          newPassword: [m.errors.weakPassword],
        });
      }
      throw new Error(`updateUser: ${updateError.code ?? updateError.message}`);
    }

    // must_change_password faqat server (service role) tomonidan o'chiriladi.
    const admin = createSupabaseAdminClient();
    const { error: flagError } = await admin
      .from("profiles")
      .update({ must_change_password: false })
      .eq("id", user.id);
    if (flagError) throw new Error(`profiles update: ${flagError.code || flagError.message}`);

    await clearFailures(idKey);
    return { redirectTo: ROLE_HOME[user.role] };
  },
  audit: { entityType: "profile" },
});

export type ChangePasswordState = ActionResult<{ redirectTo: string }> | null;

export async function changePasswordFormAction(
  _prev: ChangePasswordState,
  formData: FormData,
): Promise<ChangePasswordState> {
  const res = await changePassword(formToObject(formData) as ChangePasswordInput);
  if (res.ok) redirect(res.data.redirectTo);
  return res;
}

/* ------------------------------------------------------------------ */
/* Chiqish                                                             */
/* ------------------------------------------------------------------ */

const logout = defineAction({
  name: "auth.logout",
  roles: ROLES,
  input: z.object({}),
  handler: async () => {
    const supabase = await createSupabaseServerClient();
    await supabase.auth.signOut();
    return null;
  },
  audit: { entityType: "session" },
});

export async function logoutAction(): Promise<void> {
  await logout({});
  redirect(LOGIN_PATH);
}
