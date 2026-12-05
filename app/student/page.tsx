import {
  CalendarClock,
  ClipboardList,
  Clock3,
  History,
  ListChecks,
  Lock,
  PlayCircle,
  Repeat,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { EmptyState } from "@/components/empty-state";
import { ExamStatusBadge } from "@/components/exam-status-badge";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getStudentDashboard } from "@/features/dashboard/server/queries";
import type { StudentDashboard } from "@/features/dashboard/schemas";
import { requireUser } from "@/lib/auth/guard";
import { messages } from "@/lib/i18n";
import { formatDateTime } from "@/lib/time";

export const metadata: Metadata = { title: messages.student.title };

const m = messages.dashboard;

function Fact({ icon: Icon, label, value }: { icon: typeof Clock3; label: string; value: string }) {
  return (
    <div className="flex items-start gap-2">
      <Icon className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0">
        <dt className="text-muted-foreground text-xs">{label}</dt>
        <dd className="text-sm font-medium">{value}</dd>
      </div>
    </div>
  );
}

function ExamCard({ exam }: { exam: StudentDashboard["exams"][number] }) {
  const notStarted = exam.startAt ? new Date(exam.startAt) > new Date() : true;
  const reason = exam.canStart
    ? null
    : exam.attemptsUsed >= exam.maxAttempts
      ? m.noAttemptsLeft
      : notStarted
        ? m.notStartedYet
        : null;

  return (
    <Card className="flex flex-col transition-shadow hover:shadow-md" data-testid="exam-card">
      <CardHeader>
        <CardTitle className="flex items-start justify-between gap-3">
          <span className="leading-snug">{exam.title}</span>
          <ExamStatusBadge status={exam.status} />
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4">
        <dl className="grid grid-cols-2 gap-3">
          <Fact
            icon={CalendarClock}
            label={m.starts}
            value={exam.startAt ? formatDateTime(exam.startAt) : "—"}
          />
          <Fact
            icon={CalendarClock}
            label={m.ends}
            value={exam.endAt ? formatDateTime(exam.endAt) : "—"}
          />
          <Fact
            icon={Clock3}
            label={m.duration}
            value={m.minutes.replace("{n}", String(exam.durationMinutes))}
          />
          <Fact icon={ListChecks} label={m.questions} value={String(exam.questionCount)} />
          <Fact
            icon={Repeat}
            label={m.attempts}
            value={`${exam.attemptsUsed} / ${exam.maxAttempts}`}
          />
        </dl>
        <div className="mt-auto">
          {exam.canStart ? (
            <Button asChild className="w-full sm:w-auto" data-testid="exam-start">
              <Link href={`/student/exams/${exam.id}`}>
                <PlayCircle aria-hidden />
                {exam.hasOpenAttempt ? m.continue : m.start}
              </Link>
            </Button>
          ) : (
            <Button
              disabled
              variant="outline"
              className="w-full sm:w-auto"
              data-testid="exam-start-disabled"
            >
              <Lock aria-hidden />
              {reason ?? m.start}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export default async function StudentDashboardPage() {
  const user = await requireUser(["student"]);
  const data = await getStudentDashboard();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={messages.student.greeting.replace("{name}", user.fullName)}
        testId="student-title"
        description={
          data.classes.length ? (
            <span data-testid="student-classes">
              {messages.student.myClass}: {data.classes.join(", ")}
            </span>
          ) : null
        }
      />

      <section className="flex flex-col gap-3" aria-labelledby="available-exams">
        <h2 id="available-exams" className="flex items-center gap-2 text-lg font-semibold">
          <ClipboardList className="text-primary size-5" aria-hidden />
          {m.studentAvailable}
        </h2>
        {data.exams.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title={m.studentNoAvailable}
            description={m.studentNoAvailableHint}
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {data.exams.map((e) => (
              <ExamCard key={e.id} exam={e} />
            ))}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="exam-history">
        <h2 id="exam-history" className="flex items-center gap-2 text-lg font-semibold">
          <History className="text-primary size-5" aria-hidden />
          {m.studentHistory}
        </h2>
        {data.history.length === 0 ? (
          <EmptyState icon={History} title={m.studentNoHistory} />
        ) : (
          <Card className="py-2">
            <CardContent className="px-2">
              <Table data-testid="history-table">
                <TableHeader>
                  <TableRow>
                    <TableHead>{messages.pages.colExam}</TableHead>
                    <TableHead className="hidden sm:table-cell">{messages.pages.colDate}</TableHead>
                    <TableHead className="hidden sm:table-cell">
                      {messages.pages.colStatus}
                    </TableHead>
                    <TableHead>{m.score}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.history.map((h) => (
                    <TableRow key={`${h.examId}-${h.attemptNo}`}>
                      <TableCell className="font-medium whitespace-normal">
                        {h.title}
                        {/* Telefonda sana alohida ustun emas, nom ostida ko'rsatiladi — ball ustuni ekrandan chiqib ketmasin. */}
                        <span className="text-muted-foreground mt-0.5 block text-xs font-normal sm:hidden">
                          {h.submittedAt ? formatDateTime(h.submittedAt) : "—"}
                        </span>
                      </TableCell>
                      <TableCell className="text-muted-foreground hidden whitespace-nowrap sm:table-cell">
                        {h.submittedAt ? formatDateTime(h.submittedAt) : "—"}
                      </TableCell>
                      <TableCell className="hidden sm:table-cell">
                        <Badge>{messages.status.attempt[h.status]}</Badge>
                      </TableCell>
                      <TableCell>
                        {h.percent === null ? (
                          <span className="text-muted-foreground text-sm">{m.resultHidden}</span>
                        ) : (
                          <Badge variant={h.passed ? "success" : "danger"}>
                            {h.score} / {h.maxScore} · {h.percent.toFixed(1)}%
                          </Badge>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}
      </section>
    </div>
  );
}
