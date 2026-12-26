import { isTransientAuthError, retryTransient, type RetryOptions } from "@/lib/supabase/transient";

/**
 * Parol bilan kirish — tarmoq xatosini noto'g'ri parol deb hisoblamaslik uchun.
 *
 * Muammo: Supabase Auth'ga so'rov tarmoq uzilishi yoki shlyuz xatosi (502/503/504) bilan
 * tugasa ham `error` qaytadi. Uni "noto'g'ri parol" deb hisoblash ikki zarar keltiradi:
 * foydalanuvchiga noto'g'ri xabar chiqadi va xato urinish sanaladi — maktab Wi-Fi'si 5 marta
 * uzilsa, hisob 15 daqiqaga bloklanadi.
 *
 * Yechim: vaqtinchalik xatoda so'rov qisqa pauza bilan qayta yuboriladi (kirish idempotent —
 * takroriy urinish hech narsani buzmaydi). Baribir o'tmasa, natija `unavailable` bo'ladi:
 * chaqiruvchi "aloqa yo'q" xabarini ko'rsatadi va urinishni xato parol sifatida SANAMAYDI.
 */

type AuthErrorLike = { name?: string; status?: number } | null;

type SignInReply<U> = { data: { user: U | null }; error: AuthErrorLike };

export type SignInOutcome<U> =
  { kind: "ok"; user: U } | { kind: "invalid" } | { kind: "unavailable"; attempts: number };

/**
 * @param signIn bitta kirish so'rovi, masalan
 *   `signInWithRetry<{ id: string }>(() => supabase.auth.signInWithPassword({ email, password }))`
 */
export async function signInWithRetry<U>(
  signIn: () => PromiseLike<SignInReply<U>>,
  options: RetryOptions = { attempts: 3, baseDelayMs: 400 },
): Promise<SignInOutcome<U>> {
  const { result, attempts } = await retryTransient(
    signIn,
    (r) => isTransientAuthError(r.error),
    options,
  );
  if (result.error) {
    return isTransientAuthError(result.error)
      ? { kind: "unavailable", attempts }
      : { kind: "invalid" };
  }
  return result.data.user ? { kind: "ok", user: result.data.user } : { kind: "invalid" };
}
