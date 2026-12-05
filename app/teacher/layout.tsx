import { AppShell } from "@/components/app-shell";
import { requireUser } from "@/lib/auth/guard";
import { STAFF_ROLES } from "@/lib/auth/types";

export default async function TeacherLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser(STAFF_ROLES);
  return <AppShell user={user}>{children}</AppShell>;
}
