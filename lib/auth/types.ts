import type { UserRole } from "@/lib/supabase/database.types";

export type Role = UserRole;

export const ROLES = ["owner", "admin", "teacher", "student"] as const satisfies readonly Role[];

/** Tez-tez ishlatiladigan rol to'plamlari. */
export const ADMIN_ROLES = ["owner", "admin"] as const satisfies readonly Role[];
export const STAFF_ROLES = ["owner", "admin", "teacher"] as const satisfies readonly Role[];

/** Sessiyadagi tasdiqlangan foydalanuvchi (profil va tashkilotdagi roli bilan). */
export type SessionUser = {
  id: string;
  email: string | null;
  organizationId: string;
  login: string;
  role: Role;
  fullName: string;
  mustChangePassword: boolean;
};

export function hasRole(user: Pick<SessionUser, "role">, allowed: readonly Role[]): boolean {
  return allowed.includes(user.role);
}
