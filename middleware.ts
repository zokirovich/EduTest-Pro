import { NextResponse, type NextRequest } from "next/server";

import {
  CHANGE_PASSWORD_PATH,
  isAuthPage,
  protectedAreaFor,
  resolveRouteAccess,
} from "@/lib/auth/routes";
import { secureToken } from "@/lib/crypto-random";
import { publicEnv } from "@/lib/env/public";
import { buildCsp } from "@/lib/security/csp";
import { getMiddlewareSession } from "@/lib/supabase/middleware";

/**
 * Har so'rovda:
 *  1. CSP uchun yangi nonce (Next.js o'z skriptlariga avtomatik qo'yadi).
 *  2. Supabase sessiyasini yangilash.
 *  3. Himoyalangan hududlar (/admin, /teacher, /student, /change-password) uchun rol tekshiruvi.
 * Bu birinchi himoya qatlami: har bir sahifa (requireUser) va har bir action (defineAction) rolni
 * yana serverda tekshiradi.
 */
export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isDev = process.env.NODE_ENV !== "production";

  const nonce = secureToken(16);
  const csp = buildCsp({ nonce, isDev, supabaseUrl: publicEnv().NEXT_PUBLIC_SUPABASE_URL });

  const isProtected =
    Boolean(protectedAreaFor(pathname)) || pathname.startsWith(CHANGE_PASSWORD_PATH);
  const needsRole = isProtected || isAuthPage(pathname);

  const { session, unavailable, applyCookies } = await getMiddlewareSession(request, {
    loadRole: needsRole,
  });

  // Supabase javob bermadi: sessiya noma'lum — /login ga yubormaymiz. Sahifa o'zi sessiyani qayta
  // tekshiradi va hali ham aloqa bo'lmasa "Server bilan aloqa yo'q" sahifasini ko'rsatadi.
  if (needsRole && !unavailable) {
    const decision = resolveRouteAccess(pathname, session);
    if (decision.type === "redirect") {
      const res = NextResponse.redirect(new URL(decision.to, request.url));
      res.headers.set("Content-Security-Policy", csp);
      res.headers.set("Cache-Control", "private, no-store");
      return applyCookies(res);
    }
  }

  // Server Components nonce'ni shu header'lardan o'qiydi.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const res = NextResponse.next({ request: { headers: requestHeaders } });
  res.headers.set("Content-Security-Policy", csp);
  if (isProtected) res.headers.set("Cache-Control", "private, no-store");
  return applyCookies(res);
}

export const config = {
  matcher: [
    {
      // Statik fayllar, rasmlar va health-check'dan tashqari barcha yo'llar; prefetch so'rovlarsiz.
      source:
        "/((?!_next/static|_next/image|favicon.ico|api/health|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
