import "server-only";

import { writeAuditLog } from "@/features/audit/server/write-audit-log";
import type { RequestMeta } from "@/lib/actions/create-define-action";
import type { Role } from "@/lib/auth/types";
import { serverEnv } from "@/lib/env/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

import { splitPdfPages } from "../import/pdf-pages";
import { downloadImportFile, parseDefaults, storeOcrText } from "./import-processor";

export type OcrProvider = {
  name: string;
  /** Bitta sahifalik PDF → matn. */
  recognizePage(pdf: Uint8Array, pageNo: number): Promise<string>;
};

export function ocrConfigured(): boolean {
  return Boolean(serverEnv().OCR_SPACE_API_KEY);
}

/** ocr.space API (kalit faqat serverda, OCR_SPACE_API_KEY). */
export function ocrSpaceProvider(): OcrProvider {
  const env = serverEnv();
  const key = env.OCR_SPACE_API_KEY;
  if (!key) throw new Error("OCR_SPACE_API_KEY berilmagan");
  return {
    name: "ocr.space",
    async recognizePage(pdf, pageNo) {
      const form = new FormData();
      form.set(
        "file",
        new Blob([pdf as unknown as BlobPart], { type: "application/pdf" }),
        `page-${pageNo}.pdf`,
      );
      form.set("filetype", "PDF");
      form.set("language", env.OCR_SPACE_LANGUAGE);
      form.set("OCREngine", "2");
      form.set("isTable", "false");
      form.set("scale", "true");
      const res = await fetch("https://api.ocr.space/parse/image", {
        method: "POST",
        headers: { apikey: key },
        body: form,
        signal: AbortSignal.timeout(90_000),
      });
      if (!res.ok) throw new Error(`OCR xizmati javobi: HTTP ${res.status}`);
      const json = (await res.json()) as {
        IsErroredOnProcessing?: boolean;
        ErrorMessage?: string | string[];
        ParsedResults?: { ParsedText?: string }[];
      };
      if (json.IsErroredOnProcessing) {
        const msg = Array.isArray(json.ErrorMessage)
          ? json.ErrorMessage.join("; ")
          : json.ErrorMessage;
        throw new Error(`OCR xatosi: ${msg ?? "noma'lum"}`);
      }
      return (json.ParsedResults ?? []).map((r) => r.ParsedText ?? "").join("\n");
    },
  };
}

/**
 * Fon jarayoni: skanerlangan PDF'ni sahifama-sahifa OCR qiladi, `ocr_progress`ni yangilab boradi,
 * so'ng matnni oddiy import kabi tahlil qiladi. Server javobidan keyin `after()` ichida ishlaydi,
 * shuning uchun admin klient bilan (ish egasi oldindan tekshirilgan) yoziladi.
 */
export async function runOcrJob(
  job: { id: string; bankId: string; path: string; defaults: unknown },
  actor: { id: string; role: Role; organizationId: string },
  /** So'rov paytida olingan (IP, user-agent, request id) — fon jarayonida headers yo'q. */
  meta: RequestMeta,
  provider: OcrProvider = ocrSpaceProvider(),
) {
  const db = createSupabaseAdminClient();
  const setProgress = (p: number) =>
    db
      .from("import_jobs")
      .update({ ocr_progress: Math.max(0, Math.min(100, Math.round(p))) })
      .eq("id", job.id);

  try {
    const bytes = await downloadImportFile(job.path);
    const pages = await splitPdfPages(bytes);
    const texts: string[] = [];
    for (let i = 0; i < pages.length; i++) {
      texts.push(await provider.recognizePage(pages[i]!, i + 1));
      await setProgress(((i + 1) / pages.length) * 95);
    }
    const counts = await storeOcrText(
      db,
      { id: job.id, bankId: job.bankId, defaults: parseDefaults(job.defaults) },
      texts.join("\n\n"),
      { provider: provider.name, pages: pages.length },
    );
    await setProgress(100);
    await writeAuditLog(
      {
        action: "questions.import_ocr",
        status: "success",
        actorId: actor.id,
        actorRole: actor.role,
        organizationId: actor.organizationId,
        entityType: "import_job",
        entityId: job.id,
        metadata: { provider: provider.name, pages: pages.length, ...counts },
      },
      meta,
    ).catch(() => undefined);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[ocr] xato", { jobId: job.id, message });
    await db
      .from("import_jobs")
      .update({
        phase: "failed",
        status: "failed",
        error: `OCR bajarilmadi: ${message}`.slice(0, 2000),
      })
      .eq("id", job.id);
    await writeAuditLog(
      {
        action: "questions.import_ocr",
        status: "error",
        actorId: actor.id,
        actorRole: actor.role,
        organizationId: actor.organizationId,
        entityType: "import_job",
        entityId: job.id,
        metadata: { error: message.slice(0, 300) },
      },
      meta,
    ).catch(() => undefined);
    // Fayl o'chirilmaydi: foydalanuvchi OCR'ni qayta boshlashi mumkin.
  }
}
