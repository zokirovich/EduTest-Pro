import { studentListParamsSchema } from "@/features/students/schemas";
import {
  CSV_MIME,
  safeFileName,
  studentsCsv,
  studentsXlsx,
  XLSX_MIME,
} from "@/features/students/server/files";
import { listStudents, STUDENTS_EXPORT_LIMIT } from "@/features/students/server/queries";
import { auditRoute, fileResponse, guardStaffRoute } from "@/features/students/server/route-auth";

export const dynamic = "force-dynamic";

/**
 * O'quvchilar ro'yxatini eksport (?format=xlsx|csv + ro'yxat sahifasidagi filtrlar).
 * Ma'lumot RLS ostida olinadi: o'qituvchi faqat o'z sinflarini eksport qiladi.
 * Har bir katak formula-injection himoyasidan o'tadi (lib/spreadsheet/sanitize).
 */
export async function GET(request: Request) {
  const guard = await guardStaffRoute("students.export", { limit: 20, windowMs: 60_000 });
  if (!guard.ok) return guard.response;

  const sp = new URL(request.url).searchParams;
  const format = sp.get("format") === "csv" ? "csv" : "xlsx";
  const params = studentListParamsSchema.parse(Object.fromEntries(sp));

  const list = await listStudents(
    { q: params.q, classId: params.class, status: params.status },
    { page: 1, pageSize: STUDENTS_EXPORT_LIMIT },
  );
  await auditRoute(guard.user, "students.export", "success", {
    format,
    count: list.rows.length,
    total: list.total,
    filters: { q: params.q ?? null, classId: params.class ?? null, status: params.status ?? "all" },
  });

  if (format === "csv") {
    return fileResponse(studentsCsv(list.rows), safeFileName("oquvchilar", "csv"), CSV_MIME);
  }
  return fileResponse(await studentsXlsx(list.rows), safeFileName("oquvchilar", "xlsx"), XLSX_MIME);
}
