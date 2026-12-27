import "server-only";

import { cache } from "react";

import { ServiceUnavailableError } from "@/lib/errors/unavailable";
import { log } from "@/lib/log";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isTransientAuthError, isTransientPgResult } from "@/lib/supabase/transient";

import type { SessionUser } from "./types";

/**
 * Joriy foydalanuvchini qaytaradi yoki null.
 * - Token Supabase Auth serverida tekshiriladi (getUser).
 * - Rol faqat bazadagi `organization_members` jadvalidan olinadi (JWT/mijozga ishonilmaydi).
 * - Profil yoki a'zolik faol bo'lmasa (is_active=false, deleted_at) — sessiyasiz deb hisoblanadi.
 * Ikkala so'rov ham foydalanuvchining o'z sessiyasi bilan, RLS ostida bajariladi.
 * React `cache` bir so'rov davomida takroriy chaqiruvlarni birlashtiradi.
 *
 * Supabase javob bermasa (tarmoq/shlyuz xatosi) — `ServiceUnavailableError` tashlanadi, null EMAS:
 * aks holda tarmoq uzilishi "tizimga kirmagan" deb tushunilib, foydalanuvchi /login ga otilardi.
 */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await createSupabaseServerClient();

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (isTransientAuthError(userError)) throw new ServiceUnavailableError("auth.getUser");
  if (userError || !user) return null;

  const profileRes = await supabase
    .from("profiles")
    .select("organization_id, login, full_name, is_active, must_change_password, deleted_at")
    .eq("id", user.id)
    .maybeSingle();
  const { data: profile, error: profileError } = profileRes;

  if (isTransientPgResult(profileRes)) throw new ServiceUnavailableError("profiles");
  if (profileError) {
    log.error("auth.profile_read_failed", { userId: user.id, code: profileError.code });
    return null;
  }
  if (!profile || !profile.is_active || profile.deleted_at) return null;

  const memberRes = await supabase
    .from("organization_members")
    .select("role, is_active")
    .eq("user_id", user.id)
    .eq("organization_id", profile.organization_id)
    .maybeSingle();
  const { data: member, error: memberError } = memberRes;

  if (isTransientPgResult(memberRes)) throw new ServiceUnavailableError("organization_members");
  if (memberError) {
    log.error("auth.member_read_failed", { userId: user.id, code: memberError.code });
    return null;
  }
  if (!member || !member.is_active) return null;

  return {
    id: user.id,
    email: user.email ?? null,
    organizationId: profile.organization_id,
    login: profile.login,
    role: member.role,
    fullName: profile.full_name,
    mustChangePassword: profile.must_change_password,
  };
});
