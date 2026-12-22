import { NextResponse } from "next/server";

import {
  filtersFromParams,
  RESULTS_EXPORT_MAX,
  RESULTS_PDF_MAX,
  resultsParamsSchema,
  type ResultRow,
  type ResultsStats,
} from "@/features/results/schemas";
import { csvChunk, resultsPdf, resultsXlsx } from "@/features/results/server/export";
import { describeFilters } from "@/features/results/lib/filters-text";
import { iterateResults, resultFilterOptions } from "@/features/results/server/queries";
import { auditRoute, fileResponse, guardStaffRoute } from "@/lib/http/staff-route";

export const dynamic = "force-dynamic";

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const CSV_MIME = "text/csv; charset=utf-8";
const PDF_MIME = "application/pdf";

function fileName(ext: "xlsx" | "csv" | "pdf"): string {
  const stamp = new Date()
    .toLocaleString("sv-SE", { timeZone: "Asia/Tashkent" })
    .slice(0, 16)
    .replace(/[^0-9]/g, "");
  return `natijalar-${stamp}.${ext}`;
}

/**
 * Natijalar eksporti: ?format=xlsx|csv|pdf + natijalar sahifasidagi filtrlar.
 * Tartib: sessiya → rol (xodim) → rate limit → Zod (URL) → ma'lumot (o'qituvchining o'z sessiyasi,
 * bazada can_manage_exam) → audit. Ma'lumot RESULTS_EXPORT_CHUNK qatordan bo'laklab o'qiladi;
 * CSV oqim (stream) bo'lib yuboriladi — katta ro'yxat xotirada to'planmaydi.
 */
export async function GET(request: Request) {
  const guard = await guardStaffRoute("results.export", { limit: 20, windowMs: 60_000 });
  if (!guard.ok) return guard.response;
  const user = guard.user;

  const sp = new URL(request.url).searchParams;
  const formatRaw = sp.get("format");
  const format = formatRaw === "csv" || formatRaw === "pdf" ? formatRaw : "xlsx";
  const params = resultsParamsSchema.parse(Object.fromEntries(sp));
  const filters = filtersFromParams(params);
  const auditFilters = {
    q: filters.q ?? null,
    examId: filters.examId ?? null,
    classId: filters.classId ?? null,
    status: filters.status ?? "all",
    sort: filters.sort ?? "submitted",
    dir: filters.dir ?? "desc",
  };

  if (format === "csv") {
    // Birinchi bo'lak so'rov kontekstida olinadi (sessiya, audit); qolganlari oqim davomida.
    const encoder = new TextEncoder();
    const chunks = iterateResults(filters, RESULTS_EXPORT_MAX);
    const firstChunk = await chunks.next();
    const total = firstChunk.done ? 0 : firstChunk.value.total;
    await auditRoute(
      user,
      "results.export",
      "success",
      { format, count: Math.min(total, RESULTS_EXPORT_MAX), total, filters: auditFilters },
      { type: "exam_result" },
    );
    let pending: IteratorResult<{ rows: ResultRow[] }> | null = firstChunk;
    let first = true;
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const next = pending ?? (await chunks.next());
          pending = null;
          if (next.done) {
            if (first) controller.enqueue(encoder.encode(csvChunk([], true)));
            controller.close();
            return;
          }
          controller.enqueue(encoder.encode(csvChunk(next.value.rows, first)));
          first = false;
        } catch (err) {
          console.error("[results.export] CSV oqimi uzildi", { err: String(err) });
          controller.error(err);
        }
      },
      async cancel() {
        await chunks.return(undefined);
      },
    });
    return new NextResponse(stream as unknown as BodyInit, {
      status: 200,
      headers: {
        "Content-Type": CSV_MIME,
        "Content-Disposition": `attachment; filename="${fileName("csv")}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  const limit = format === "pdf" ? RESULTS_PDF_MAX : RESULTS_EXPORT_MAX;
  const rows: ResultRow[] = [];
  let total = 0;
  let stats: ResultsStats | null = null;
  for await (const chunk of iterateResults(filters, limit)) {
    rows.push(...chunk.rows);
    total = chunk.total;
    stats ??= chunk.stats;
  }

  await auditRoute(
    user,
    "results.export",
    "success",
    { format, count: rows.length, total, filters: auditFilters },
    { type: "exam_result" },
  );

  if (format === "pdf") {
    const options = await resultFilterOptions();
    const pdf = await resultsPdf(rows, {
      generatedAt: new Date(),
      filters: describeFilters(filters, options),
      stats: stats ?? {
        count: 0,
        passed: 0,
        minScore: null,
        maxScore: null,
        avgScore: null,
        minPercent: null,
        maxPercent: null,
        avgPercent: null,
        avgTimeSeconds: null,
      },
      total,
      truncatedAt: total > rows.length ? rows.length : null,
    });
    return fileResponse(pdf, fileName("pdf"), PDF_MIME);
  }
  return fileResponse(await resultsXlsx(rows), fileName("xlsx"), XLSX_MIME);
}
