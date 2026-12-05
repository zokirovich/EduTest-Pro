import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

import { publicEnv } from "@/lib/env/public";

import { hardenCookieOptions, SESSION_COOKIE_OPTIONS } from "./cookies";
import type { Database } from "./database.types";
import { supabaseFetch } from "./fetch-retry";

/**
 * Server Components / Server Actions / Route Handlers uchun klient.
 * Foydalanuvchi sessiyasi (httpOnly cookie) bilan ishlaydi — RLS to'liq amal qiladi.
 */
export async function createSupabaseServerClient() {
  const env = publicEnv();
  const cookieStore = await cookies();

  return createServerClient<Database>(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookieOptions: SESSION_COOKIE_OPTIONS,
      global: { fetch: supabaseFetch },
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            for (const { name, value, options } of cookiesToSet) {
              cookieStore.set(name, value, hardenCookieOptions(options));
            }
          } catch {
            // Server Component ichidan cookie yozib bo'lmaydi — sessiyani middleware yangilaydi.
          }
        },
      },
    },
  );
}
