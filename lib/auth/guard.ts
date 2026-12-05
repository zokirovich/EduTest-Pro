import "server-only";

import { redirect } from "next/navigation";

import { CHANGE_PASSWORD_PATH, LOGIN_PATH, ROLE_HOME } from "./routes";
import { getSessionUser } from "./session";
import type { Role, SessionUser } from "./types";

/**
 * Sahifa/layout uchun server tekshiruvi (middleware'dan mustaqil, ikkinchi qatlam).
 * Sessiya yo'q → /login; parolni almashtirish shart → /change-password; rol mos emas → o'z sahifasi.
 */
export async function requireUser(allowed?: readonly Role[]): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect(LOGIN_PATH);
  if (user.mustChangePassword) redirect(CHANGE_PASSWORD_PATH);
  if (allowed && !allowed.includes(user.role)) redirect(ROLE_HOME[user.role]);
  return user;
}

/** Faqat tizimga kirganlik (parolni almashtirish sahifasi uchun). */
export async function requireSignedIn(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect(LOGIN_PATH);
  return user;
}
