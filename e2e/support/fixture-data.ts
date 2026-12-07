import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { createClient } from "@supabase/supabase-js";

import type { Database } from "../../lib/supabase/database.types";
import { supabaseFetch } from "../../lib/supabase/fetch-retry";

/** E2E uchun yaratilgan foydalanuvchilar (har ishga tushishda yangi, oxirida o'chiriladi). */
export type E2EUser = {
  id: string;
  login: string;
  email: string;
  password: string;
  fullName: string;
};
export type E2EState = {
  orgId: string;
  orgSlug: string;
  classId: string;
  teacher: E2EUser;
  /** 4-bosqich: sinflarni boshqarish uchun tashkilot egasi */
  owner: E2EUser;
  student: E2EUser;
  freshStudent: E2EUser;
  lockedStudent: E2EUser;
  /** 3-bosqich: dashboard uchun haqiqiy ma'lumot */
  activeExamId: string;
  completedExamId: string;
  completedExamTitle: string;
};

export const STATE_FILE = join(process.cwd(), "test-results", "e2e-state.json");

export function adminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error(
      "E2E: .env.local da NEXT_PUBLIC_SUPABASE_URL va SUPABASE_SERVICE_ROLE_KEY bo'lishi kerak",
    );
  }
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    // Tarmoq uzilishida xavfsiz (idempotent) so'rovlar qayta uriniladi — ilova bilan bir xil siyosat
    global: { fetch: supabaseFetch },
  });
}

export function randomPassword(): string {
  // harf + raqam talabi bajariladi
  return `E2e-${randomBytes(9).toString("base64url")}7x`;
}

export function randomSuffix(): string {
  return randomBytes(4).toString("hex");
}

export function saveState(state: E2EState) {
  mkdirSync(dirname(STATE_FILE), { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

export function loadState(): E2EState {
  return JSON.parse(readFileSync(STATE_FILE, "utf8")) as E2EState;
}

/** Test foydalanuvchisi IP'si bo'yicha hisoblagichlar (lokal dev server). */
export const LOCAL_IP_KEYS = ["ip:unknown", "ip:::1", "ip:127.0.0.1", "ip:::ffff:127.0.0.1"];
