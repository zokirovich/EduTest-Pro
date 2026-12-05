import {
  CheckCircle2,
  ClipboardList,
  GraduationCap,
  Library,
  PlayCircle,
  Target,
  Users,
} from "lucide-react";
import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { TeacherCharts } from "@/features/dashboard/components/teacher-charts";
import { getTeacherDashboard } from "@/features/dashboard/server/queries";
import { requireUser } from "@/lib/auth/guard";
import { STAFF_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: messages.dashboard.teacherTitle };

const m = messages.dashboard;

export default async function TeacherDashboardPage() {
  const user = await requireUser(STAFF_ROLES);
  const supabase = await createSupabaseServerClient();

  const [data, { data: org }] = await Promise.all([
    getTeacherDashboard(),
    supabase.from("organizations").select("name, slug").eq("id", user.organizationId).single(),
  ]);
  const s = data.stats;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={m.teacherTitle}
        testId="teacher-title"
        description={m.teacherSubtitle.replace("{org}", org?.name ?? "")}
        actions={
          org ? (
            <div className="bg-card rounded-lg border px-3 py-1.5 text-sm">
              <span className="text-muted-foreground">{messages.teacher.orgCode}: </span>
              <code className="font-mono font-semibold" data-testid="org-code">
                {org.slug}
              </code>
            </div>
          ) : null
        }
      />

      <section
        aria-label={m.teacherTitle}
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
      >
        <StatCard
          label={m.statStudents}
          value={s.students}
          icon={GraduationCap}
          testId="stat-students"
        />
        <StatCard label={m.statClasses} value={s.classes} icon={Users} testId="stat-classes" />
        <StatCard label={m.statBanks} value={s.banks} icon={Library} testId="stat-banks" />
        <StatCard label={m.statExams} value={s.exams} icon={ClipboardList} testId="stat-exams" />
        <StatCard
          label={m.statActive}
          value={s.activeExams}
          icon={PlayCircle}
          tone="warning"
          testId="stat-active"
        />
        <StatCard
          label={m.statCompleted}
          value={s.completedExams}
          icon={CheckCircle2}
          tone="success"
          testId="stat-completed"
        />
        <StatCard
          label={m.statAverage}
          value={s.averagePercent === null ? "—" : `${s.averagePercent.toFixed(1)}%`}
          hint={s.results ? m.statAverageHint.replace("{n}", String(s.results)) : m.noResultsYet}
          icon={Target}
          tone="success"
          testId="stat-average"
        />
      </section>

      <TeacherCharts data={data} />
    </div>
  );
}
