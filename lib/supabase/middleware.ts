import { createServerClient, type CookieOptions } from "@supabase/ssr";
import type { NextRequest, NextResponse } from "next/server";

import type { RouteSession } from "@/lib/auth/routes";
import { publicEnv } from "@/lib/env/public";
import { isTransientAuthError, isTransientPgResult } from "@/lib/supabase/transient";

import { hardenCookieOptions, SESSION_COOKIE_OPTIONS } from "./cookies";
import type { Database } from "./database.types";

type PendingCookie = { name: string; value: string; options: CookieOptions };

/**
 * Middleware uchun: Supabase sessiyasini yangilaydi (token muddati tugasa refresh) va
 * kerak bo'lsa foydalanuvchining roli va "parolni almashtirish shart" belgisini o'qiydi.
 * Rol faqat bazadan (RLS ostida, foydalanuvchining o'z qatorlari) olinadi.
 *
 * Yangilangan cookie'lar `applyCookies` orqali yakuniy javobga (next yoki redirect) qo'yiladi.
 *
 * `unavailable: true` — Supabase javob bermadi (tarmoq/shlyuz). Bunda sessiya NOMA'LUM: middleware
 * foydalanuvchini /login ga yubormasligi kerak (sahifaning o'zi "aloqa yo'q" xatosini ko'rsatadi).
 */
export async function getMiddlewareSession(
  request: NextRequest,
  { loadRole }: { loadRole: boolean },
): Promise<{
  session: RouteSession;
  unavailable: boolean;
  applyCookies: (res: NextResponse) => NextResponse;
}> {
  const env = publicEnv();
  const pending: PendingCookie[] = [];

  const supabase = createServerClient<Database>(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookieOptions: SESSION_COOKIE_OPTIONS,
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value, options } of cookiesToSet) {
            // keyingi handler'lar (Server Components) yangilangan tokenni ko'rishi uchun
            request.cookies.set(name, value);
            pending.push({ name, value, options: hardenCookieOptions(options) });
          }
        },
      },
    },
  );

  // Muhim: getUser() tokenni Supabase Auth serverida tekshiradi (getSession() emas).
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  let unavailable = isTransientAuthError(userError);

  let session: RouteSession = null;
  if (user && loadRole) {
    const profileRes = await supabase
      .from("profiles")
      .select("organization_id, is_active, must_change_password, deleted_at")
      .eq("id", user.id)
      .maybeSingle();
    if (isTransientPgResult(profileRes)) unavailable = true;
    const profile = profileRes.data;

    if (profile && profile.is_active && !profile.deleted_at) {
      const memberRes = await supabase
        .from("organization_members")
        .select("role, is_active")
        .eq("user_id", user.id)
        .eq("organization_id", profile.organization_id)
        .maybeSingle();
      if (isTransientPgResult(memberRes)) unavailable = true;
      const member = memberRes.data;

      if (member?.is_active) {
        session = { role: member.role, mustChangePassword: profile.must_change_password };
      }
    }
  }

  return {
    session,
    unavailable,
    applyCookies(res) {
      for (const { name, value, options } of pending) res.cookies.set(name, value, options);
      return res;
    },
  };
}
