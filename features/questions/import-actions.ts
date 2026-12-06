"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";

import {
  ActionError,
  defineAction,
  getRequestMeta,
  type ActionResult,
} from "@/lib/actions/define-action";
import { STAFF_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import { createSupabaseServerClient } from "@/lib/supabase/server";

import { checkDeclaredFile, CONTENT_TYPE, type FileKind } from "./import/file-check";
import { questionTextHash } from "./import/hash";
import { emptyMapping, type ColumnMapping } from "./import/table-parser";
import type { Issue, QuestionPayload } from "./import/types";
import { checkPayload, refreshDuplicates, severityOf } from "./import/validate";
import {
  createImportSchema,
  jobIdSchema,
  remapSchema,
  updateItemSchema,
  type CreateImportInput,
  type JobIdInput,
  type RemapInput,
  type UpdateItemInput,
} from "./schemas";
import {
  IMPORT_BUCKET,
  parseDefaults,
  processImport,
  removeImportFile,
} from "./server/import-processor";
import { ocrConfigured, runOcrJob } from "./server/ocr";

const im = messages.importQuestions;

type Db = Awaited<ReturnType<typeof createSupabaseServerClient>>;

type JobRecord = {
  id: string;
  bank_id: string;
  organization_id: string;
  storage_path: string | null;
  file_kind: string | null;
  phase: string;
  defaults: Json;
  meta: Json;
};

/** Ish RLS orqali o'qiladi: faqat ish egasi (bankni boshqaradigan) yoki admin ko'radi. */
async function loadJob(db: Db, jobId: string): Promise<JobRecord> {
  const { data, error } = await db
    .from("import_jobs")
    .select("id, bank_id, organization_id, storage_path, file_kind, phase, defaults, meta")
    .eq("id", jobId)
    .maybeSingle();
  if (error) throw new Error(`import_jobs: ${error.code || error.message}`);
  if (!data) throw new ActionError("NOT_FOUND", "Import topilmadi");
  return data;
}

function processable(job: JobRecord) {
  if (!job.storage_path || !job.file_kind)
    throw new ActionError("BUSINESS_RULE", "Fayl yuklanmagan");
  return {
    id: job.id,
    bankId: job.bank_id,
    kind: job.file_kind as FileKind,
    path: job.storage_path,
    defaults: parseDefaults(job.defaults),
  };
}

/* ------------------------------------------------------------------ */
/* 1. Ish yaratish + imzolangan yuklash URL'i                          */
/* ------------------------------------------------------------------ */

export type UploadTicket = { jobId: string; path: string; token: string; contentType: string };

/**
 * Tartib: sessiya → rol → Zod → biznes qoida (bank ruxsati, fayl turi/hajmi) → ish + signed upload URL → audit.
 * Fayl brauzerdan TO'G'RIDAN-TO'G'RI Storage'ga yuklanadi (server orqali emas), bucket yopiq;
 * URL faqat shu bitta yo'l uchun va qisqa muddatli.
 */
const createImport = defineAction({
  name: "questions.import_create",
  roles: STAFF_ROLES,
  input: createImportSchema,
  rateLimit: { limit: 30, windowMs: 10 * 60_000 },
  handler: async ({ input, user }): Promise<UploadTicket> => {
    const declared = checkDeclaredFile({
      name: input.fileName,
      size: input.size,
      mime: input.mime,
    });
    if (!declared.ok)
      throw new ActionError("VALIDATION", declared.error, { file: [declared.error] });
    const kind = declared.value;

    const db = await createSupabaseServerClient();
    const { data: bank } = await db
      .from("question_banks")
      .select("id, organization_id")
      .eq("id", input.bankId)
      .is("deleted_at", null)
      .maybeSingle();
    if (!bank) throw new ActionError("NOT_FOUND", messages.banks.notFound);

    const jobId = crypto.randomUUID();
    const path = `${bank.organization_id}/${jobId}/source.${kind}`;
    const { error } = await db.from("import_jobs").insert({
      id: jobId,
      organization_id: bank.organization_id,
      bank_id: bank.id,
      created_by: user.id,
      source_filename: input.fileName.slice(0, 255),
      storage_path: path,
      file_kind: kind,
      file_size: input.size,
      defaults: input.defaults as unknown as Json,
      phase: "uploaded",
      status: "pending",
    });
    if (error) throw new Error(`import_jobs: ${error.code || error.message}`);

    const admin = createSupabaseAdminClient();
    const { data: signed, error: signError } = await admin.storage
      .from(IMPORT_BUCKET)
      .createSignedUploadUrl(path);
    if (signError || !signed) throw new Error(`storage sign: ${signError?.message ?? "unknown"}`);

    return { jobId, path: signed.path, token: signed.token, contentType: CONTENT_TYPE[kind] };
  },
  audit: {
    entityType: "import_job",
    entityId: (_i, out) => out.jobId,
    metadata: (input) => ({
      bankId: input.bankId,
      fileName: input.fileName.slice(0, 120),
      size: input.size,
    }),
  },
});

export async function createImportAction(
  input: CreateImportInput,
): Promise<ActionResult<UploadTicket>> {
  return createImport(input);
}

/* ------------------------------------------------------------------ */
/* 2. Yuklangandan keyin: tekshirish va tahlil                         */
/* ------------------------------------------------------------------ */

const processJob = defineAction({
  name: "questions.import_process",
  roles: STAFF_ROLES,
  input: jobIdSchema,
  rateLimit: { limit: 60, windowMs: 10 * 60_000 },
  handler: async ({ input }) => {
    const db = await createSupabaseServerClient();
    const job = await loadJob(db, input.jobId);
    if (!["uploaded", "parsing", "ready", "failed"].includes(job.phase)) {
      throw new ActionError("BUSINESS_RULE", im.alreadyCommitted);
    }
    const res = await processImport(db, processable(job));
    revalidatePath(`/teacher/banks/${job.bank_id}/import/${job.id}`);
    return { jobId: job.id, bankId: job.bank_id, phase: res.phase };
  },
  audit: {
    entityType: "import_job",
    entityId: (_i, out) => out.jobId,
    metadata: (_i, out) => ({ phase: out.phase }),
  },
});

export async function processImportAction(
  input: JobIdInput,
): Promise<ActionResult<{ bankId: string; phase: string }>> {
  const res = await processJob(input);
  return res.ok ? { ok: true, data: { bankId: res.data.bankId, phase: res.data.phase } } : res;
}

/* ------------------------------------------------------------------ */
/* 3. XLSX/CSV ustun xaritasi                                          */
/* ------------------------------------------------------------------ */

const remapJob = defineAction({
  name: "questions.import_remap",
  roles: STAFF_ROLES,
  input: remapSchema,
  rateLimit: { limit: 60, windowMs: 10 * 60_000 },
  handler: async ({ input }) => {
    const db = await createSupabaseServerClient();
    const job = await loadJob(db, input.jobId);
    if (job.phase !== "ready" || !(job.file_kind === "csv" || job.file_kind === "xlsx")) {
      throw new ActionError("BUSINESS_RULE", "Ustun xaritasi faqat Excel/CSV fayl uchun");
    }
    const mapping = { ...emptyMapping(), ...input.mapping } as ColumnMapping;
    const res = await processImport(db, processable(job), mapping);
    revalidatePath(`/teacher/banks/${job.bank_id}/import/${job.id}`);
    return { jobId: job.id, phase: res.phase };
  },
  audit: {
    entityType: "import_job",
    entityId: (_i, out) => out.jobId,
    metadata: (input) => ({ mapping: input.mapping as unknown as Json }),
  },
});

export async function remapImportAction(
  input: RemapInput,
): Promise<ActionResult<{ phase: string }>> {
  const res = await remapJob(input);
  return res.ok ? { ok: true, data: { phase: res.data.phase } } : res;
}

/* ------------------------------------------------------------------ */
/* 4. Preview: savolni tahrirlash / chiqarib tashlash                   */
/* ------------------------------------------------------------------ */

async function bankHashSet(db: Db, bankId: string): Promise<Set<string>> {
  const { data } = await db
    .from("questions")
    .select("text_hash")
    .eq("bank_id", bankId)
    .is("deleted_at", null)
    .limit(10_000);
  return new Set((data ?? []).map((r) => r.text_hash));
}

const updateItem = defineAction({
  name: "questions.import_item",
  roles: STAFF_ROLES,
  input: updateItemSchema,
  rateLimit: { limit: 600, windowMs: 10 * 60_000 },
  handler: async ({ input }) => {
    const db = await createSupabaseServerClient();
    const job = await loadJob(db, input.jobId);
    if (job.phase !== "ready") throw new ActionError("BUSINESS_RULE", im.alreadyCommitted);

    const { data: item } = await db
      .from("import_job_items")
      .select("id, status")
      .eq("id", input.itemId)
      .eq("job_id", job.id)
      .maybeSingle();
    if (!item) throw new ActionError("NOT_FOUND", "Qator topilmadi");

    if (input.action === "edit") {
      const payload: QuestionPayload = {
        text: input.question.text,
        type: input.question.type,
        options: input.question.options,
        correct: input.question.correct,
        subject: input.question.subject ?? null,
        topic: input.question.topic ?? null,
        difficulty: input.question.difficulty,
        points: input.question.points,
      };
      // Qo'lda tahrirlangach parser ogohlantirishlari (raqam tushib qolgani va h.k.) endi ahamiyatsiz
      const issues = checkPayload(payload);
      const { error } = await db
        .from("import_job_items")
        .update({
          payload: payload as unknown as Json,
          issues: issues as unknown as Json,
          severity: severityOf(issues),
          text_hash: questionTextHash(payload.text),
          status: "pending",
        })
        .eq("id", item.id);
      if (error) throw new Error(`import_job_items: ${error.code || error.message}`);
    } else {
      const { error } = await db
        .from("import_job_items")
        .update({ status: input.action === "exclude" ? "skipped" : "pending" })
        .eq("id", item.id);
      if (error) throw new Error(`import_job_items: ${error.code || error.message}`);
    }

    // Takroriy savollarni butun ish bo'yicha qayta hisoblash
    const { data: all } = await db
      .from("import_job_items")
      .select("id, row_no, source, text_hash, issues, status")
      .eq("job_id", job.id)
      .order("row_no")
      .limit(2000);
    const changed = refreshDuplicates(
      (all ?? []).map((r) => ({
        id: r.id,
        rowNo: r.row_no,
        source: r.source ?? String(r.row_no),
        hash: r.text_hash ?? "",
        issues: (r.issues ?? []) as Issue[],
        active: r.status === "pending",
      })),
      await bankHashSet(db, job.bank_id),
    );
    for (const [id, v] of changed) {
      await db
        .from("import_job_items")
        .update({ issues: v.issues as unknown as Json, severity: v.severity })
        .eq("id", id);
    }
    revalidatePath(`/teacher/banks/${job.bank_id}/import/${job.id}`);
    return { itemId: item.id, jobId: job.id, action: input.action };
  },
  audit: {
    entityType: "import_job",
    entityId: (_i, out) => out.jobId,
    metadata: (_i, out) => ({ itemId: out.itemId, action: out.action }),
  },
});

export async function updateImportItemAction(
  input: UpdateItemInput,
): Promise<ActionResult<{ itemId: string }>> {
  const res = await updateItem(input);
  return res.ok ? { ok: true, data: { itemId: res.data.itemId } } : res;
}

/* ------------------------------------------------------------------ */
/* 5. Tasdiqlash: bankka atomik yozish                                  */
/* ------------------------------------------------------------------ */

export type CommitResult = { imported: number; skipped: number; already: boolean };

const commitJob = defineAction({
  name: "questions.import_commit",
  roles: STAFF_ROLES,
  input: jobIdSchema,
  rateLimit: { limit: 30, windowMs: 10 * 60_000 },
  handler: async ({ input }) => {
    const db = await createSupabaseServerClient();
    const job = await loadJob(db, input.jobId);
    // Bitta tranzaksiya, qulf bilan; takroriy chaqiruv "already" qaytaradi (idempotent)
    const { data, error } = await db.rpc("commit_import_job", { p_job: job.id });
    if (error) {
      if (error.hint === "job_not_ready")
        throw new ActionError("BUSINESS_RULE", im.alreadyCommitted);
      if (error.code === "42501") throw new ActionError("NOT_FOUND", "Import topilmadi");
      throw new Error(`commit_import_job: ${error.code || error.message}`);
    }
    const r = data as unknown as CommitResult;
    await removeImportFile(job.storage_path); // vaqtinchalik fayl endi kerak emas
    revalidatePath(`/teacher/banks/${job.bank_id}`);
    return { jobId: job.id, bankId: job.bank_id, ...r };
  },
  audit: {
    entityType: "import_job",
    entityId: (_i, out) => out.jobId,
    metadata: (_i, out) => ({
      bankId: out.bankId,
      imported: out.imported,
      skipped: out.skipped,
      already: out.already,
    }),
  },
});

export async function commitImportAction(input: JobIdInput): Promise<ActionResult<CommitResult>> {
  const res = await commitJob(input);
  return res.ok
    ? {
        ok: true,
        data: { imported: res.data.imported, skipped: res.data.skipped, already: res.data.already },
      }
    : res;
}

const cancelJob = defineAction({
  name: "questions.import_cancel",
  roles: STAFF_ROLES,
  input: jobIdSchema,
  rateLimit: { limit: 60, windowMs: 10 * 60_000 },
  handler: async ({ input }) => {
    const db = await createSupabaseServerClient();
    const job = await loadJob(db, input.jobId);
    if (job.phase === "completed") throw new ActionError("BUSINESS_RULE", im.alreadyCommitted);
    const { error } = await db
      .from("import_jobs")
      .update({ phase: "cancelled", status: "failed" })
      .eq("id", job.id);
    if (error) throw new Error(`import_jobs: ${error.code || error.message}`);
    await removeImportFile(job.storage_path);
    revalidatePath(`/teacher/banks/${job.bank_id}`);
    return { jobId: job.id, bankId: job.bank_id };
  },
  audit: { entityType: "import_job", entityId: (_i, out) => out.jobId },
});

export async function cancelImportAction(
  input: JobIdInput,
): Promise<ActionResult<{ bankId: string }>> {
  const res = await cancelJob(input);
  return res.ok ? { ok: true, data: { bankId: res.data.bankId } } : res;
}

/* ------------------------------------------------------------------ */
/* 6. OCR (skanerlangan PDF): fon jarayoni                              */
/* ------------------------------------------------------------------ */

const startOcr = defineAction({
  name: "questions.import_ocr_start",
  roles: STAFF_ROLES,
  input: jobIdSchema,
  rateLimit: { limit: 10, windowMs: 10 * 60_000 },
  handler: async ({ input, user }) => {
    if (!ocrConfigured()) throw new ActionError("BUSINESS_RULE", im.ocrNotConfigured);
    const db = await createSupabaseServerClient();
    const job = await loadJob(db, input.jobId);
    if (!(job.phase === "ocr_required" || (job.phase === "failed" && job.file_kind === "pdf"))) {
      throw new ActionError("BUSINESS_RULE", "Bu import uchun OCR kerak emas");
    }
    // Holatni shartli o'zgartiramiz: ikki marta bosilsa, ikkinchisi hech narsani o'zgartirmaydi
    const { data: claimed, error } = await db
      .from("import_jobs")
      .update({ phase: "ocr_processing", status: "processing", ocr_progress: 0, error: null })
      .eq("id", job.id)
      .in("phase", ["ocr_required", "failed"])
      .select("id")
      .maybeSingle();
    if (error) throw new Error(`import_jobs: ${error.code || error.message}`);
    if (!claimed) throw new ActionError("CONFLICT", "OCR allaqachon boshlangan");

    const p = processable(job);
    const meta = await getRequestMeta();
    // Javob qaytgandan keyin fon jarayonida (Vercel: maxDuration ichida)
    after(() =>
      runOcrJob(
        { id: p.id, bankId: p.bankId, path: p.path, defaults: job.defaults },
        { id: user.id, role: user.role, organizationId: user.organizationId },
        meta,
      ),
    );
    return { jobId: job.id };
  },
  audit: { entityType: "import_job", entityId: (_i, out) => out.jobId },
});

export async function startOcrAction(input: JobIdInput): Promise<ActionResult<{ jobId: string }>> {
  return startOcr(input);
}
