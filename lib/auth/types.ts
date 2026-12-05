import type { AppRole } from "@/lib/supabase/database.types";

export type Role = AppRole;

export const ROLES = ["admin", "teacher", "student"] as const satisfies readonly Role[];

/** Sessiyadagi tasdiqlangan foydalanuvchi (profil bilan birga). */
export type SessionUser = {
  id: string;
  email: string | null;
  role: Role;
  fullName: string;
  mustChangePassword: boolean;
};

export function hasRole(user: Pick<SessionUser, "role">, allowed: readonly Role[]): boolean {
  return allowed.includes(user.role);
}
