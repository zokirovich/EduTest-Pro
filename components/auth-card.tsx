import { GraduationCap } from "lucide-react";
import Link from "next/link";

import { messages } from "@/lib/i18n";

/** Kirish/ro'yxatdan o'tish sahifalari uchun markazlashgan karta. */
export function AuthCard({
  title,
  subtitle,
  children,
  wide = false,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <main className="from-accent/60 to-background flex min-h-dvh items-center justify-center bg-gradient-to-b px-4 py-12">
      <div className={`w-full ${wide ? "max-w-xl" : "max-w-md"}`}>
        <Link
          href="/"
          className="mb-6 flex items-center justify-center gap-2 text-lg font-semibold"
        >
          <GraduationCap className="text-primary size-6" aria-hidden />
          {messages.app.name}
        </Link>
        <section className="bg-card rounded-xl border p-6 shadow-sm sm:p-8">
          <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
          {subtitle ? <p className="text-muted-foreground mt-1.5 text-sm">{subtitle}</p> : null}
          <div className="mt-6">{children}</div>
        </section>
      </div>
    </main>
  );
}
