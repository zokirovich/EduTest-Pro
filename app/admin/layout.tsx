import { AppShell } from "@/components/app-shell";
import { requireUser } from "@/lib/auth/guard";
import { ADMIN_ROLES } from "@/lib/auth/types";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser(ADMIN_ROLES);
  return <AppShell user={user}>{children}</AppShell>;
}
