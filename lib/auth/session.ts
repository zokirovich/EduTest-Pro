import "server-only";

import { cache } from "react";

import { createSupabaseServerClient } from "@/lib/supabase/server";

import type { SessionUser } from "./types";

/**
 * Joriy foydalanuvchini qaytaradi yoki null.
 * - Token Supabase Auth serverida tekshiriladi (getUser).
 * - Rol faqat bazadagi `profiles` jadvalidan olinadi (JWT/mijozga ishonilmaydi).
 * - Faol bo'lmagan (is_active=false) foydalanuvchi sessiyasiz deb hisoblanadi.
 * React `cache` bir so'rov davomida takroriy chaqiruvlarni birlashtiradi.
 */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await createSupabaseServerClient();

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError || !user) return null;

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role, full_name, is_active, must_change_password")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError) {
    console.error("[auth] profilni o'qishda xato", { userId: user.id, code: profileError.code });
    return null;
  }
  if (!profile || !profile.is_active) return null;

  return {
    id: user.id,
    email: user.email ?? null,
    role: profile.role,
    fullName: profile.full_name,
    mustChangePassword: profile.must_change_password,
  };
});
