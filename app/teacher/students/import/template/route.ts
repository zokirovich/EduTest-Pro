import { manageableClasses } from "@/features/classes/server/queries";
import {
  CSV_MIME,
  importTemplateCsv,
  importTemplateXlsx,
  safeFileName,
  XLSX_MIME,
} from "@/features/students/server/files";
import { fileResponse, guardStaffRoute } from "@/features/students/server/route-auth";

export const dynamic = "force-dynamic";

/** Import uchun namunaviy shablon: ?format=xlsx (standart) yoki ?format=csv */
export async function GET(request: Request) {
  const guard = await guardStaffRoute("students.import_template");
  if (!guard.ok) return guard.response;

  const format = new URL(request.url).searchParams.get("format") === "csv" ? "csv" : "xlsx";
  if (format === "csv") {
    return fileResponse(importTemplateCsv(), safeFileName("oquvchilar-shablon", "csv"), CSV_MIME);
  }
  const classes = await manageableClasses();
  return fileResponse(
    await importTemplateXlsx(classes),
    safeFileName("oquvchilar-shablon", "xlsx"),
    XLSX_MIME,
  );
}
