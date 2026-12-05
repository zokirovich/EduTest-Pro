import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { publicEnv } from "@/lib/env/public";

import type { Database } from "./database.types";

/**
 * Har so'rovda Supabase sessiyasini yangilaydi (access token muddati tugasa refresh).
 * Rolga qarab yo'naltirish 1-bosqichda shu funksiyaga qo'shiladi.
 */
export async function updateSession(request: NextRequest) {
  const env = publicEnv();
  let response = NextResponse.next({ request });

  const supabase = createServerClient<Database>(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
        },
      },
    },
  );

  // Muhim: getUser() tokenni Supabase Auth serverida tekshiradi (getSession() emas).
  await supabase.auth.getUser();

  return response;
}
