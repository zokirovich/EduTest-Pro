import { z } from "zod";

/** public.dashboard_teacher() javobi. Raqamlar Postgres'dan string/number bo'lib kelishi mumkin. */
const num = z.coerce.number();
const nullableNum = z.preprocess(
  (v) => (v === null || v === undefined ? null : Number(v)),
  z.number().nullable(),
);

export const teacherDashboardSchema = z.object({
  stats: z.object({
    students: num,
    classes: num,
    banks: num,
    exams: num,
    activeExams: num,
    completedExams: num,
    averagePercent: nullableNum,
    results: num,
  }),
  examAverages: z.array(z.object({ title: z.string(), avgPercent: num, results: num })),
  classAverages: z.array(z.object({ name: z.string(), avgPercent: num, results: num })),
  topStudents: z.array(z.object({ fullName: z.string(), avgPercent: num, exams: num })),
  trend: z.array(z.object({ title: z.string(), date: z.string(), avgPercent: num })),
});
export type TeacherDashboard = z.infer<typeof teacherDashboardSchema>;

const examStatus = z.enum(["draft", "scheduled", "active", "completed", "archived"]);
const attemptStatus = z.enum(["in_progress", "submitted", "expired", "graded"]);

/** public.dashboard_student() javobi. */
export const studentDashboardSchema = z.object({
  profile: z.object({ fullName: z.string(), login: z.string() }).nullable(),
  classes: z.array(z.string()),
  exams: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      status: examStatus,
      startAt: z.string().nullable(),
      endAt: z.string().nullable(),
      durationMinutes: num,
      questionCount: num,
      maxAttempts: num,
      attemptsUsed: num,
      hasOpenAttempt: z.boolean(),
      canStart: z.boolean(),
    }),
  ),
  history: z.array(
    z.object({
      examId: z.string(),
      title: z.string(),
      attemptNo: num,
      status: attemptStatus,
      submittedAt: z.string().nullable(),
      percent: nullableNum,
      score: nullableNum,
      maxScore: nullableNum,
      passed: z.boolean().nullable(),
    }),
  ),
});
export type StudentDashboard = z.infer<typeof studentDashboardSchema>;
