import {
  BarChart3,
  CheckCircle2,
  GraduationCap,
  LogIn,
  ShieldCheck,
  UserPlus,
  Users,
  XCircle,
} from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { checkHealth } from "@/lib/health";
import { messages } from "@/lib/i18n";
import { formatDateTime } from "@/lib/time";

export const dynamic = "force-dynamic";

function StatusRow({ label, ok, detail }: { label: string; ok: boolean; detail?: string }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border px-4 py-3">
      <span className="text-sm font-medium">{label}</span>
      <span
        className={`inline-flex items-center gap-1.5 text-sm font-medium ${ok ? "text-success" : "text-destructive"}`}
      >
        {ok ? <CheckCircle2 aria-hidden /> : <XCircle aria-hidden />}
        {ok ? messages.home.statusOk : messages.home.statusFail}
        {detail ? <span className="text-muted-foreground font-normal">({detail})</span> : null}
      </span>
    </div>
  );
}

export default async function HomePage() {
  const health = await checkHealth();
  const m = messages.home;

  const features = [
    { icon: Users, title: m.features.teacherTitle, text: m.features.teacherText },
    { icon: GraduationCap, title: m.features.studentTitle, text: m.features.studentText },
    { icon: BarChart3, title: m.features.resultsTitle, text: m.features.resultsText },
  ];

  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-10 px-6 py-16">
      <header className="flex flex-col gap-3">
        <div className="bg-accent text-accent-foreground inline-flex w-fit items-center gap-2 rounded-full px-3 py-1 text-xs font-medium">
          <ShieldCheck className="size-3.5" aria-hidden />
          {m.stageNote}
        </div>
        <h1 className="text-4xl font-bold tracking-tight">{messages.app.name}</h1>
        <p className="text-muted-foreground max-w-2xl text-lg">{messages.app.tagline}</p>
        <div className="mt-2 flex flex-wrap gap-3">
          <Button asChild size="lg">
            <Link href="/login">
              <LogIn aria-hidden />
              {m.login}
            </Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link href="/register">
              <UserPlus aria-hidden />
              {m.register}
            </Link>
          </Button>
        </div>
      </header>

      <section className="grid gap-4 sm:grid-cols-3">
        {features.map(({ icon: Icon, title, text }) => (
          <Card key={title}>
            <CardHeader>
              <Icon className="text-primary size-6" aria-hidden />
              <CardTitle className="mt-2">{title}</CardTitle>
              <CardDescription>{text}</CardDescription>
            </CardHeader>
          </Card>
        ))}
      </section>

      <Card>
        <CardHeader>
          <CardTitle>{m.statusTitle}</CardTitle>
          <CardDescription>
            {m.checkedAt}: {formatDateTime(health.checkedAt)}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <StatusRow label={m.statusEnv} ok={health.env === "ok"} />
          <StatusRow
            label={m.statusSupabase}
            ok={health.supabase === "ok"}
            detail={
              health.supabaseLatencyMs !== null ? `${health.supabaseLatencyMs} ms` : undefined
            }
          />
        </CardContent>
      </Card>
    </main>
  );
}
