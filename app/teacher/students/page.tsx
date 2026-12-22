import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  GraduationCap,
  Pencil,
  Search,
  UserPlus,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { manageableClasses } from "@/features/classes/server/queries";
import { studentListParamsSchema } from "@/features/students/schemas";
import { listStudents, STUDENTS_PAGE_SIZE } from "@/features/students/server/queries";
import { ResetPasswordButton } from "@/features/users/components/reset-password-button";
import { requireUser } from "@/lib/auth/guard";
import { STAFF_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";

export const metadata: Metadata = { title: messages.students.title };

const sm = messages.students;

export default async function StudentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireUser(STAFF_ROLES);
  const sp = await searchParams;
  const params = studentListParamsSchema.parse(sp);
  const page = params.page ?? 1;
  const filters = { q: params.q, classId: params.class, status: params.status };

  // RLS: o'qituvchi faqat o'z sinflaridagi o'quvchilarni oladi; admin — butun tashkilot.
  const [list, classes] = await Promise.all([listStudents(filters, { page }), manageableClasses()]);
  const hasFilters = Boolean(
    params.q || params.class || (params.status && params.status !== "all"),
  );

  const exportQuery = new URLSearchParams();
  if (params.q) exportQuery.set("q", params.q);
  if (params.class) exportQuery.set("class", params.class);
  if (params.status) exportQuery.set("status", params.status);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={sm.title}
        description={sm.subtitle}
        actions={
          <>
            <Button asChild>
              <Link
                href={`/teacher/students/new${params.class ? `?class=${params.class}` : ""}`}
                data-testid="student-new"
              >
                <UserPlus aria-hidden />
                {sm.newStudent}
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/teacher/students/import" data-testid="student-import">
                <FileSpreadsheet aria-hidden />
                {sm.import}
              </Link>
            </Button>
          </>
        }
      />

      {sp.saved === "deleted" ? (
        <Alert variant="success" className="flex items-center gap-2" data-testid="student-deleted">
          <CheckCircle2 className="text-success size-4" aria-hidden />
          {sm.deleted}
        </Alert>
      ) : null}

      {/* key: filtrlar o'zgarganda (masalan "Tozalash") forma qayta yaratiladi — eski tanlovlar qolmaydi */}
      <form
        key={`${params.q ?? ""}|${params.class ?? ""}|${params.status ?? ""}`}
        className="grid gap-2 sm:grid-cols-[1fr_auto_auto_auto] sm:items-center"
        role="search"
        action="/teacher/students"
      >
        <label htmlFor="student-q" className="sr-only">
          {messages.common.search}
        </label>
        <Input
          id="student-q"
          name="q"
          defaultValue={params.q ?? ""}
          placeholder={messages.common.searchPlaceholder}
          maxLength={100}
        />
        <label htmlFor="student-class" className="sr-only">
          {sm.class}
        </label>
        <NativeSelect
          id="student-class"
          name="class"
          defaultValue={params.class ?? ""}
          className="sm:w-48"
        >
          <option value="">{sm.allClasses}</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.academicYear})
            </option>
          ))}
        </NativeSelect>
        <label htmlFor="student-status" className="sr-only">
          {sm.colStatus}
        </label>
        <NativeSelect
          id="student-status"
          name="status"
          defaultValue={params.status ?? "all"}
          className="sm:w-48"
        >
          <option value="all">{sm.statusAll}</option>
          <option value="active">{sm.statusActive}</option>
          <option value="inactive">{sm.statusInactive}</option>
        </NativeSelect>
        <div className="flex gap-2">
          <Button type="submit" variant="outline" className="flex-1 sm:flex-none">
            <Search aria-hidden />
            {messages.common.filter}
          </Button>
          {hasFilters ? (
            <Button asChild variant="ghost">
              <Link href="/teacher/students">{messages.common.reset}</Link>
            </Button>
          ) : null}
        </div>
      </form>

      {list.total === 0 ? (
        hasFilters ? (
          <EmptyState
            icon={Search}
            title={messages.common.noResults}
            description={messages.common.noResultsHint}
          />
        ) : (
          <EmptyState icon={GraduationCap} title={sm.empty} description={sm.emptyHint} />
        )
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-end gap-2 text-sm">
            <span className="text-muted-foreground">{sm.exportLabel}:</span>
            <Button asChild variant="outline" size="sm">
              <a
                href={`/teacher/students/export?format=xlsx&${exportQuery}`}
                download
                data-testid="export-xlsx"
              >
                <Download aria-hidden />
                {sm.exportXlsx}
              </a>
            </Button>
            <Button asChild variant="outline" size="sm">
              <a
                href={`/teacher/students/export?format=csv&${exportQuery}`}
                download
                data-testid="export-csv"
              >
                <Download aria-hidden />
                {sm.exportCsv}
              </a>
            </Button>
          </div>
          <Card className="py-2">
            <CardContent className="px-2">
              <Table data-testid="students-table">
                <TableHeader>
                  <TableRow>
                    <TableHead>{sm.colName}</TableHead>
                    <TableHead className="hidden sm:table-cell">{sm.colLogin}</TableHead>
                    <TableHead className="hidden md:table-cell">{sm.colClass}</TableHead>
                    <TableHead className="hidden sm:table-cell">{sm.colStatus}</TableHead>
                    <TableHead className="text-right">{sm.colActions}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.rows.map((s) => (
                    <TableRow key={s.id} className="align-top" data-testid="student-row">
                      <TableCell className="font-medium whitespace-normal">
                        <Link href={`/teacher/students/${s.id}`} className="hover:underline">
                          {s.fullName}
                        </Link>
                        <span className="text-muted-foreground block font-mono text-xs font-normal sm:hidden">
                          {s.login}
                          {s.className ? ` · ${s.className}` : ""}
                        </span>
                      </TableCell>
                      <TableCell className="hidden font-mono sm:table-cell">{s.login}</TableCell>
                      <TableCell className="hidden md:table-cell">{s.className ?? "—"}</TableCell>
                      <TableCell className="hidden sm:table-cell">
                        {!s.isActive ? (
                          <Badge variant="danger">{sm.statusInactive}</Badge>
                        ) : s.mustChangePassword ? (
                          <Badge variant="warning">{sm.mustChange}</Badge>
                        ) : (
                          <Badge variant="success">{sm.statusActive}</Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col items-end gap-2 sm:flex-row sm:justify-end">
                          <Button asChild variant="ghost" size="sm">
                            <Link
                              href={`/teacher/students/${s.id}`}
                              aria-label={`${messages.common.edit}: ${s.fullName}`}
                            >
                              <Pencil aria-hidden />
                              <span className="hidden lg:inline">{messages.common.edit}</span>
                            </Link>
                          </Button>
                          <ResetPasswordButton studentId={s.id} studentName={s.fullName} />
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}

      <Pagination
        page={page}
        pageSize={STUDENTS_PAGE_SIZE}
        total={list.total}
        basePath="/teacher/students"
        params={{ q: params.q, class: params.class, status: params.status }}
      />
    </div>
  );
}
