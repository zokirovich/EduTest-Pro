import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Database, Json } from "@/lib/supabase/database.types";

import { checkFileContent, type FileKind } from "../import/file-check";
import { parseImportFile, parseOcrText, TooManyQuestionsError } from "../import/parse-file";
import type { ColumnMapping } from "../import/table-parser";
import type { DraftQuestion, ImportDefaults, ValidatedItem } from "../import/types";
import { validateDrafts } from "../import/validate";
import type { ImportMeta } from "./queries";

export const IMPORT_BUCKET = "question-imports";

type Db = SupabaseClient<Database>;

export class ImportProcessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImportProcessError";
  }
}

/** Storage'dan faylni server (service_role) orqali yuklab olish. */
export async function downloadImportFile(path: string): Promise<Uint8Array> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.storage.from(IMPORT_BUCKET).download(path);
  if (error || !data) {
    throw new ImportProcessError(
      "Fayl topilmadi. Yuklash tugaganini tekshiring yoki faylni qayta yuklang.",
    );
  }
  return new Uint8Array(await data.arrayBuffer());
}

export async function removeImportFile(path: string | null) {
  if (!path) return;
  const admin = createSupabaseAdminClient();
  const { error } = await admin.storage.from(IMPORT_BUCKET).remove([path]);
  if (error) console.error("[import] fayl o'chirilmadi", { path, error: error.message });
}

/** Bankdagi mavjud savollar hash'lari (takrorlarni aniqlash uchun). */
async function bankHashes(db: Db, bankId: string): Promise<Set<string>> {
  const out = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("questions")
      .select("text_hash")
      .eq("bank_id", bankId)
      .is("deleted_at", null)
      .range(from, from + 999);
    if (error) throw new Error(`questions: ${error.code || error.message}`);
    for (const r of data ?? []) out.add(r.text_hash);
    if (!data || data.length < 1000) break;
  }
  return out;
}

function counts(items: readonly ValidatedItem[]) {
  return {
    ok: items.filter((i) => i.severity === "ok").length,
    warning: items.filter((i) => i.severity === "warning").length,
    error: items.filter((i) => i.severity === "error").length,
  };
}

/** Eski qatorlarni o'chirib, yangilarini 500 tadan yozadi. */
async function replaceItems(db: Db, jobId: string, items: readonly ValidatedItem[]) {
  const { error: delError } = await db.from("import_job_items").delete().eq("job_id", jobId);
  if (delError) throw new Error(`import_job_items delete: ${delError.code || delError.message}`);
  for (let i = 0; i < items.length; i += 500) {
    const chunk = items.slice(i, i + 500).map((it) => ({
      job_id: jobId,
      row_no: it.rowNo,
      source: it.source.slice(0, 50),
      payload: it.payload as unknown as Json,
      severity: it.severity,
      issues: it.issues as unknown as Json,
      text_hash: it.hash,
    }));
    const { error } = await db.from("import_job_items").insert(chunk);
    if (error) throw new Error(`import_job_items insert: ${error.code || error.message}`);
  }
}

async function setJob(
  db: Db,
  jobId: string,
  patch: Database["public"]["Tables"]["import_jobs"]["Update"],
) {
  const { error } = await db.from("import_jobs").update(patch).eq("id", jobId);
  if (error) throw new Error(`import_jobs update: ${error.code || error.message}`);
}

/** Savollar → tekshirish → qatorlarni yozish → ish "ready". */
async function storeDrafts(
  db: Db,
  job: { id: string; bankId: string; defaults: ImportDefaults },
  drafts: DraftQuestion[],
  meta: ImportMeta,
) {
  const existing = await bankHashes(db, job.bankId);
  const items = validateDrafts(drafts, { defaults: job.defaults, existingHashes: existing });
  await replaceItems(db, job.id, items);
  const c = counts(items);
  await setJob(db, job.id, {
    phase: "ready",
    status: "pending",
    total_items: items.length,
    failed_items: c.error,
    error:
      items.length === 0 ? "Faylda savol topilmadi. Namuna fayllardagi formatni tekshiring." : null,
    meta: { ...meta, counts: c } as unknown as Json,
  });
  return c;
}

export type ProcessableJob = {
  id: string;
  bankId: string;
  kind: FileKind;
  path: string;
  defaults: ImportDefaults;
};

/**
 * Faylni qayta ishlash. `db` — foydalanuvchi klienti (RLS) yoki fon jarayonida admin klient.
 * Xato bo'lsa ish "failed" holatiga o'tadi va sababi saqlanadi.
 */
export async function processImport(db: Db, job: ProcessableJob, mapping?: ColumnMapping | null) {
  await setJob(db, job.id, {
    phase: "parsing",
    status: "processing",
    started_at: new Date().toISOString(),
  });
  try {
    const bytes = await downloadImportFile(job.path);
    const check = await checkFileContent(job.kind, bytes);
    if (!check.ok) throw new ImportProcessError(check.error);

    const parsed = await parseImportFile(job.kind, bytes, mapping);
    if (parsed.mode === "ocr_required") {
      await setJob(db, job.id, {
        phase: "ocr_required",
        status: "pending",
        meta: { mode: "ocr_required", pages: parsed.pages } as unknown as Json,
        error: null,
      });
      return { phase: "ocr_required" as const };
    }
    const meta: ImportMeta =
      parsed.mode === "table"
        ? {
            mode: "table",
            header: parsed.header,
            sample: parsed.sample,
            mapping: parsed.mapping,
            problems: parsed.problems,
          }
        : { mode: "text", pages: parsed.pages };
    if (parsed.mode === "table" && parsed.problems.length > 0) {
      // Ustun xaritasi to'liq emas — foydalanuvchi tanlaydi
      await replaceItems(db, job.id, []);
      await setJob(db, job.id, {
        phase: "ready",
        status: "pending",
        total_items: 0,
        failed_items: 0,
        meta: { ...meta, counts: { ok: 0, warning: 0, error: 0 } } as unknown as Json,
        error: null,
      });
      return { phase: "ready" as const };
    }
    await storeDrafts(db, job, parsed.drafts, meta);
    return { phase: "ready" as const };
  } catch (err) {
    const message =
      err instanceof ImportProcessError || err instanceof TooManyQuestionsError
        ? err.message
        : "Faylni o'qib bo'lmadi. U buzilgan yoki qo'llab-quvvatlanmaydigan formatda bo'lishi mumkin.";
    if (!(err instanceof ImportProcessError || err instanceof TooManyQuestionsError)) {
      console.error("[import] qayta ishlashda xato", { jobId: job.id, err: String(err) });
    }
    await setJob(db, job.id, { phase: "failed", status: "failed", error: message.slice(0, 2000) });
    return { phase: "failed" as const, error: message };
  }
}

/** OCR natijasi (matn) → savollar (fon jarayoni, admin klient). */
export async function storeOcrText(
  db: Db,
  job: { id: string; bankId: string; defaults: ImportDefaults },
  text: string,
  ocr: { provider: string; pages: number },
) {
  const drafts = parseOcrText(text);
  return storeDrafts(db, job, drafts, { mode: "text", pages: ocr.pages, ocr });
}

export function parseDefaults(raw: unknown): ImportDefaults {
  const d = (raw ?? {}) as Partial<ImportDefaults>;
  return {
    subject: typeof d.subject === "string" && d.subject ? d.subject : null,
    topic: typeof d.topic === "string" && d.topic ? d.topic : null,
    difficulty: d.difficulty === "easy" || d.difficulty === "hard" ? d.difficulty : "medium",
    points: typeof d.points === "number" && d.points > 0 ? d.points : 1,
  };
}
