import { randomUUID } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";

import { createAuthUser } from "../../lib/supabase/auth-users";
import type { Database } from "../../lib/supabase/database.types";
import {
  isTransientPgResult,
  retryTransient,
  writeVerified,
  type PgResultLike,
} from "../../lib/supabase/transient";

/*
 * E2E test ma'lumotlarini tarmoq uzilishiga chidamli yozish.
 *
 * INSERT'ni ko'r-ko'rona qayta yuborib bo'lmaydi (birinchi urinish serverda bajarilgan bo'lishi
 * mumkin). Shuning uchun qatorlar oldindan yaratilgan kalitlar bilan yoziladi va vaqtinchalik
 * xatodan keyin avval TEKSHIRILADI (allaqachon yozilganmi), keyin kerak bo'lsa qayta yuboriladi —
 * ilovadagi `writeVerified` bilan bir xil qoida. O'qishlar (GET) va PATCH'larni fetch qatlami
 * (lib/supabase/fetch-retry) o'zi qayta urinadi.
 */

type Admin = SupabaseClient<Database>;
type RowsQuery = () => PromiseLike<{ data: unknown[] | null; error: unknown }>;

/** Yozuv tekshiruvi: kutilgan qatorlar bor → true, umuman yo'q → false, qisman/aniqlanmadi → null. */
export function rowsPresent(query: RowsQuery, expected = 1): () => Promise<boolean | null> {
  return async () => {
    const { data, error } = await query();
    if (error || !data) return null;
    if (data.length >= expected) return true;
    return data.length === 0 ? false : null;
  };
}

/** Bitta (yoki bir nechta qatorli, atomar) INSERT: vaqtinchalik xatoda tekshirib qayta urinadi. */
export async function seedWrite(
  label: string,
  write: () => PromiseLike<PgResultLike>,
  verify: () => Promise<boolean | null>,
): Promise<void> {
  const res = await writeVerified(write, verify);
  if (!res.applied) {
    const detail = res.result.error?.message ?? "noma'lum xato";
    throw new Error(`${label}: ${detail}${res.uncertain ? " (holat noma'lum)" : ""}`);
  }
}

/** Takrorlansa natija o'zgarmaydigan RPC (masalan, grade_attempt, sync_exam_statuses). */
export async function seedRpc(label: string, call: () => PromiseLike<PgResultLike>): Promise<void> {
  const { result } = await retryTransient(call, isTransientPgResult);
  if (result.error) throw new Error(`${label}: ${result.error.message ?? "noma'lum xato"}`);
}

/** Auth foydalanuvchi: oldindan yaratilgan ID bilan, vaqtinchalik xatoda xavfsiz qayta urinadi. */
export async function seedAuthUser(
  admin: Admin,
  { email, password }: { email: string; password: string },
): Promise<string> {
  const res = await createAuthUser(admin.auth.admin, { id: randomUUID(), email, password });
  if (res.status === "created") return res.userId;
  throw new Error(
    `auth user ${email}: ${res.status === "failed" ? res.detail : "email allaqachon band"}`,
  );
}
