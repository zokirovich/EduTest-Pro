import type { Metadata } from "next";

import { AuthCard } from "@/components/auth-card";
import { RegisterForm } from "@/features/auth/components/register-form";
import { messages } from "@/lib/i18n";

export const metadata: Metadata = { title: messages.auth.registerTitle };

export default function RegisterPage() {
  return (
    <AuthCard title={messages.auth.registerTitle} subtitle={messages.auth.registerSubtitle} wide>
      <RegisterForm />
    </AuthCard>
  );
}
