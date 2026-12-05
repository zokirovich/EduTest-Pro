import { AppShell } from "@/components/app-shell";
import { requireUser } from "@/lib/auth/guard";

export default async function StudentLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser(["student"]);
  return <AppShell user={user}>{children}</AppShell>;
}
