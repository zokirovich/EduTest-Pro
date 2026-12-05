import { ShieldAlert } from "lucide-react";
import type { Metadata } from "next";

import { AuthCard } from "@/components/auth-card";
import { Alert } from "@/components/ui/alert";
import { ChangePasswordForm } from "@/features/auth/components/change-password-form";
import { requireSignedIn } from "@/lib/auth/guard";
import { messages } from "@/lib/i18n";

export const metadata: Metadata = { title: messages.auth.changeTitle };

export default async function ChangePasswordPage() {
  const user = await requireSignedIn();

  return (
    <AuthCard title={messages.auth.changeTitle} subtitle={user.fullName}>
      {user.mustChangePassword ? (
        <Alert variant="info" className="mb-4 flex gap-2" data-testid="must-change-notice">
          <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{messages.auth.changeForcedNotice}</span>
        </Alert>
      ) : null}
      <ChangePasswordForm username={user.login} />
    </AuthCard>
  );
}
