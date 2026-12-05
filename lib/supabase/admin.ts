import "server-only";

import { createClient } from "@supabase/supabase-js";

import { serverEnv } from "@/lib/env/server";

import type { Database } from "./database.types";
import { supabaseFetch } from "./fetch-retry";

/**
 * Service role klienti — RLS'ni chetlab o'tadi.
 * FAQAT serverda, sessiya + rol tekshiruvidan keyin (defineAction ichida) ishlatiladi.
 * `server-only` importi bu faylni mijoz bundle'iga qo'shishga urinishni build vaqtida to'xtatadi.
 */
export function createSupabaseAdminClient() {
  const env = serverEnv();
  return createClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: supabaseFetch },
  });
}
