import type { Metadata } from "next";

import { AuthCard } from "@/components/auth-card";
import { LoginForm } from "@/features/auth/components/login-form";
import { ORG_SLUG_RE } from "@/lib/auth/identifier";
import { safeNextPath } from "@/lib/auth/routes";
import { messages } from "@/lib/i18n";

export const metadata: Metadata = { title: messages.auth.loginTitle };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[]; org?: string | string[] }>;
}) {
  const sp = await searchParams;
  const next = safeNextPath(typeof sp.next === "string" ? sp.next : null) ?? undefined;
  const orgParam = typeof sp.org === "string" ? sp.org.toLowerCase() : "";
  const defaultOrg = ORG_SLUG_RE.test(orgParam) ? orgParam : undefined;

  return (
    <AuthCard title={messages.auth.loginTitle} subtitle={messages.auth.loginSubtitle}>
      <LoginForm next={next} defaultOrg={defaultOrg} />
    </AuthCard>
  );
}
