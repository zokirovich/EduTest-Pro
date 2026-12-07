import {
  isTransientAuthError,
  retryTransient,
  type AuthErrorLike,
  type RetryOptions,
} from "./transient";

/**
 * Auth foydalanuvchilarini tarmoq uzilishiga chidamli (idempotent) yaratish va o'chirish.
 *
 * Muammo: `createUser` — POST. Javob yo'qolsa, foydalanuvchi serverda yaratilganmi-yo'qmi noma'lum:
 * oddiy qayta yuborish "email band" xatosini beradi, kompensatsiya esa ID ni bilmagani uchun uni
 * o'chira olmaydi — "yetim" auth hisobi qoladi va o'sha login keyin ham band bo'lib turadi.
 *
 * Yechim: ID oldindan (`crypto.randomUUID()`) yaratiladi va so'rovda yuboriladi — bu idempotentlik
 * kaliti. Noma'lum natijadan keyin foydalanuvchi shu ID bo'yicha (`getUserById`) tekshiriladi:
 *   - topildi (email mos) → uni bizning urinishimiz yaratgan: muvaffaqiyat;
 *   - topilmadi → yaratilmagan; "email band" bo'lsa — haqiqatan boshqa foydalanuvchi;
 *   - tekshirib bo'lmadi → `maybeCreated`: kompensatsiya shu ID ni o'chiradi (yo'q bo'lsa 404 — bu ham muvaffaqiyat).
 * Bu modul `server-only` emas: E2E tozalash ham ishlatadi. Kalit (service role) klient bilan keladi.
 */

type UserLike = { id: string; email?: string | null };
type UserResult = { data: { user: UserLike | null }; error: AuthErrorLike };

export type CreateUserAttributes = {
  id: string;
  email: string;
  password: string;
  email_confirm: boolean;
  user_metadata?: object;
  app_metadata?: object;
};

/** supabase-js `auth.admin` ning bizga kerakli qismi (unit testlarda soxta klient beriladi). */
export interface AuthAdminLike {
  createUser(attributes: CreateUserAttributes): Promise<UserResult>;
  getUserById(uid: string): Promise<UserResult>;
  deleteUser(id: string): Promise<{ error: AuthErrorLike }>;
}

export type NewAuthUser = {
  /** Oldindan yaratilgan ID — idempotentlik kaliti. */
  id: string;
  email: string;
  /** Barcha urinishlarda bir xil bo'lishi shart (oldingi urinish yaratgan hisob shu parol bilan qoladi). */
  password: string;
  userMetadata?: Record<string, unknown>;
  appMetadata?: Record<string, unknown>;
};

export type CreateUserResult =
  | { status: "created"; userId: string }
  | { status: "exists" }
  | { status: "failed"; detail: string; maybeCreated: boolean };

export function isUserNotFound(error: AuthErrorLike): boolean {
  return Boolean(error) && (error?.status === 404 || error?.code === "user_not_found");
}

export function isEmailExists(error: AuthErrorLike): boolean {
  if (!error || isTransientAuthError(error)) return false;
  return error.code === "email_exists" || /already/i.test(error.message ?? "");
}

function errorDetail(error: AuthErrorLike): string {
  return error?.code || error?.message || error?.name || "unknown";
}

let warnedIgnoredId = false;

/** Bitta foydalanuvchi; vaqtinchalik xatoda qayta uriniladi, noma'lum natija ID bo'yicha aniqlanadi. */
export async function createAuthUser(
  admin: AuthAdminLike,
  input: NewAuthUser,
  opts?: RetryOptions,
): Promise<CreateUserResult> {
  const attributes: CreateUserAttributes = {
    id: input.id,
    email: input.email,
    password: input.password,
    email_confirm: true,
    ...(input.userMetadata ? { user_metadata: input.userMetadata } : {}),
    ...(input.appMetadata ? { app_metadata: input.appMetadata } : {}),
  };
  const { result, uncertain } = await retryTransient(
    () => admin.createUser(attributes),
    (r) => isTransientAuthError(r.error),
    opts,
  );

  const user = result.data.user;
  if (!result.error && user) {
    if (user.id !== input.id && !warnedIgnoredId) {
      warnedIgnoredId = true;
      console.warn(
        "[auth] server oldindan berilgan foydalanuvchi ID sini qabul qilmadi — qayta urinish kafolati zaif",
      );
    }
    return { status: "created", userId: user.id };
  }

  if (uncertain) {
    // Oldingi urinishlardan biri yaratgan bo'lishi mumkin ("email band" xatosi o'shandan bo'lishi mumkin)
    const own = await findOwnUser(admin, input.id, input.email);
    if (own === "yes") return { status: "created", userId: input.id };
    if (own === "unknown")
      return { status: "failed", detail: errorDetail(result.error), maybeCreated: true };
  }
  if (isEmailExists(result.error)) return { status: "exists" };
  return {
    status: "failed",
    detail: errorDetail(result.error),
    maybeCreated: !uncertain && !result.error,
  };
}

/** ID bo'yicha: shu email bilan mavjudmi? (GET — tarmoq xatosini fetch qatlami qayta urinadi) */
async function findOwnUser(
  admin: AuthAdminLike,
  id: string,
  email: string,
): Promise<"yes" | "no" | "unknown"> {
  const { data, error } = await admin.getUserById(id);
  if (data.user)
    return (data.user.email ?? "").toLowerCase() === email.toLowerCase() ? "yes" : "no";
  if (isUserNotFound(error)) return "no";
  return "unknown";
}

/** O'chirish idempotent: "topilmadi" (oldingi urinish o'chirgan) ham muvaffaqiyat. */
export async function deleteAuthUser(
  admin: AuthAdminLike,
  id: string,
  opts?: RetryOptions,
): Promise<boolean> {
  const { result } = await retryTransient(
    () => admin.deleteUser(id),
    (r) => isTransientAuthError(r.error),
    opts,
  );
  return !result.error || isUserNotFound(result.error);
}

/** Bir vaqtda ko'pi bilan `limit` ta vazifa (Auth API'ni ortiqcha yuklamaslik uchun). */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!, i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** Bir nechtasini o'chiradi; o'chirib bo'lmaganlar (yetimlar) ID lari qaytadi. */
export async function deleteAuthUsers(
  admin: AuthAdminLike,
  ids: readonly string[],
  { concurrency = 5, ...opts }: RetryOptions & { concurrency?: number } = {},
): Promise<string[]> {
  const ok = await mapLimit(ids, concurrency, (id) =>
    deleteAuthUser(admin, id, opts).catch(() => false),
  );
  return ids.filter((_, i) => !ok[i]);
}

export type CreateAllResult =
  | { ok: true; userIds: string[] }
  | { ok: false; index: number; exists: boolean; detail: string; orphans: string[] };

/**
 * "Hammasi yoki hech biri": birortasi yaratilmasa, yaratilganlari (va ehtimol yaratilganlari)
 * o'chiriladi. Birinchi xatodan keyin yangi foydalanuvchi yaratish boshlanmaydi.
 * `orphans` — kompensatsiyada o'chirib bo'lmagan ID lar (log uchun).
 */
export async function createAuthUsersAll(
  admin: AuthAdminLike,
  users: readonly NewAuthUser[],
  { concurrency = 5, ...opts }: RetryOptions & { concurrency?: number } = {},
): Promise<CreateAllResult> {
  let stop = false;
  const results = await mapLimit(
    users,
    concurrency,
    async (u): Promise<CreateUserResult | null> => {
      if (stop) return null;
      const r = await createAuthUser(admin, u, opts).catch((err: unknown): CreateUserResult => ({
        status: "failed",
        detail: String(err),
        maybeCreated: true,
      }));
      if (r.status !== "created") stop = true;
      return r;
    },
  );

  const userIds: string[] = [];
  let failedIndex = -1;
  results.forEach((r, i) => {
    if (r?.status === "created") userIds.push(r.userId);
    else if (r && failedIndex === -1) failedIndex = i;
  });
  if (failedIndex === -1) return { ok: true, userIds };

  const toDelete = results.flatMap((r, i) => {
    if (r?.status === "created") return [r.userId];
    if (r?.status === "failed" && r.maybeCreated) return [users[i]!.id];
    return [];
  });
  const orphans = await deleteAuthUsers(admin, toDelete, { concurrency, ...opts });
  const failure = results[failedIndex]!;
  return {
    ok: false,
    index: failedIndex,
    exists: failure.status === "exists",
    detail: failure.status === "failed" ? failure.detail : "email_exists",
    orphans,
  };
}
