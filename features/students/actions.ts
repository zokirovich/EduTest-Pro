"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { manageableClasses } from "@/features/classes/server/queries";
import { ActionError, defineAction, type ActionResult } from "@/lib/actions/define-action";
import { LOGIN_RE, normalizeLogin, syntheticEmail } from "@/lib/auth/identifier";
import { STAFF_ROLES } from "@/lib/auth/types";
import { generateTemporaryPassword } from "@/lib/crypto-random";
import { messages } from "@/lib/i18n";
import { parseCsv } from "@/lib/spreadsheet/csv";
import { readXlsx, SpreadsheetError } from "@/lib/spreadsheet/xlsx";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createAuthUsersAll, deleteAuthUsers } from "@/lib/supabase/auth-users";
import type { Json } from "@/lib/supabase/database.types";
import { isTransientPgResult, retryTransient, writeVerified } from "@/lib/supabase/transient";

import {
  rowsFromTable,
  validateImportRows,
  type ImportIssue,
  type RawImportRow,
  type ValidImportRow,
} from "./import-rules";
import {
  checkLoginSchema,
  commitImportSchema,
  createStudentSchema,
  setStudentActiveSchema,
  studentIdSchema,
  updateStudentSchema,
  type CommitImportInput,
  type SetStudentActiveInput,
  type StudentIdInput,
} from "./schemas";
import { credentialsXlsx } from "./server/files";

const sm = messages.students;
const im = messages.importStudents;

type Admin = ReturnType<typeof createSupabaseAdminClient>;
type RpcError = { code?: string; message?: string; hint?: string } | null;

/* ------------------------------------------------------------------ */
/* Yordamchilar                                                        */
/* ------------------------------------------------------------------ */

async function orgSlug(admin: Admin, organizationId: string): Promise<string> {
  const { data, error } = await admin
    .from("organizations")
    .select("slug")
    .eq("id", organizationId)
    .single();
  if (error || !data)
    throw new Error(`organizations: ${error?.code || error?.message || "unknown"}`);
  return data.slug;
}

async function takenLogins(
  admin: Admin,
  organizationId: string,
  logins: string[],
): Promise<Set<string>> {
  if (logins.length === 0) return new Set();
  const { data, error } = await admin.rpc("taken_logins", {
    p_org: organizationId,
    p_logins: logins,
  });
  if (error) throw new Error(`taken_logins: ${error.code || error.message}`);
  return new Set(data ?? []);
}

/** RPC xatosini (42501 + hint) foydalanuvchi xabariga aylantiradi. */
function mapStudentRpcError(error: RpcError, where: string): never {
  if (error?.code === "42501" && error.hint === "class_forbidden") {
    throw new ActionError("VALIDATION", sm.classForbidden, { classId: [sm.classForbidden] });
  }
  if (error?.code === "42501") throw new ActionError("NOT_FOUND", sm.notFound);
  if (error?.code === "23505") {
    throw new ActionError("VALIDATION", sm.loginTakenError, { login: [sm.loginTakenError] });
  }
  throw new Error(`${where}: ${error?.code || error?.message || "unknown"}`);
}

type CreatedAuthUser = { login: string; userId: string; password: string };

/**
 * Auth foydalanuvchilarini "hammasi yoki hech biri" tarzida yaratadi (`lib/supabase/auth-users`):
 * ID lar oldindan yaratiladi — tarmoq uzilib qayta urinilsa ham ikki nusxa yoki noma'lum hisob
 * qolmaydi; birortasi yaratilmasa, yaratilganlari o'chiriladi (kompensatsiya ham qayta urinadi).
 */
async function createAuthUsers(
  admin: Admin,
  slug: string,
  rows: readonly { login: string; fullName: string }[],
): Promise<
  | { ok: true; users: CreatedAuthUser[] }
  | { ok: false; login: string; exists: boolean; detail: string }
> {
  const planned = rows.map((r) => ({
    login: r.login,
    id: crypto.randomUUID(),
    email: syntheticEmail(r.login, slug),
    password: generateTemporaryPassword(),
    userMetadata: { full_name: r.fullName },
  }));
  const res = await createAuthUsersAll(admin.auth.admin, planned);
  if (!res.ok) {
    logOrphans(res.orphans);
    return { ok: false, login: planned[res.index]!.login, exists: res.exists, detail: res.detail };
  }
  return {
    ok: true,
    users: planned.map((p, i) => ({
      login: p.login,
      userId: res.userIds[i]!,
      password: p.password,
    })),
  };
}

/** Kompensatsiya: auth hisoblari o'chiriladi (profil/a'zolik/sinf CASCADE bilan ketadi). */
async function removeAuthUsers(admin: Admin, ids: readonly string[]) {
  logOrphans(await deleteAuthUsers(admin.auth.admin, ids));
}

function logOrphans(ids: readonly string[]) {
  if (ids.length > 0) {
    console.error("[students] kompensatsiya: auth hisoblari o'chirilmadi (yetim qoldi)", {
      count: ids.length,
      ids,
    });
  }
}

type StudentRpcRow = {
  user_id: string;
  login: string;
  first_name: string;
  last_name: string;
  class_id: string;
};

/**
 * Profil + a'zolik + sinf — bitta tranzaksiya (`create_students`). Bu RPC idempotent emas, shuning
 * uchun javob yo'qolsa natija profillar mavjudligi bo'yicha aniqlanadi: yozilgan bo'lsa qayta
 * yuborilmaydi, yozilmagan bo'lsa qayta yuboriladi (`writeVerified`).
 */
async function createStudentProfiles(
  admin: Admin,
  actorId: string,
  organizationId: string,
  rows: StudentRpcRow[],
) {
  const ids = rows.map((r) => r.user_id);
  return writeVerified(
    () => admin.rpc("create_students", { p_actor: actorId, p_org: organizationId, p_rows: rows }),
    async () => {
      const { count, error } = await admin
        .from("profiles")
        .select("id", { count: "exact", head: true })
        .in("id", ids);
      if (error || count === null) return null;
      if (count === ids.length) return true;
      return count === 0 ? false : null;
    },
  );
}

/* ------------------------------------------------------------------ */
/* Login bandligini real vaqtda tekshirish                             */
/* ------------------------------------------------------------------ */

export type LoginCheck = { status: "available" | "taken" | "invalid"; login: string };

const checkLogin = defineAction({
  name: "students.check_login",
  roles: STAFF_ROLES,
  input: checkLoginSchema,
  rateLimit: { limit: 120, windowMs: 60_000 },
  handler: async ({ input, user }): Promise<LoginCheck> => {
    const login = normalizeLogin(input.login);
    if (!LOGIN_RE.test(login)) return { status: "invalid", login };
    const admin = createSupabaseAdminClient();
    const taken = await takenLogins(admin, user.organizationId, [login]);
    return { status: taken.has(login) ? "taken" : "available", login };
  },
  audit: false,
});

export async function checkLoginAction(login: string): Promise<ActionResult<LoginCheck>> {
  return checkLogin({ login });
}

/* ------------------------------------------------------------------ */
/* Bitta o'quvchi yaratish                                             */
/* ------------------------------------------------------------------ */

export type CreatedStudent = {
  studentId: string;
  fullName: string;
  login: string;
  className: string;
  orgSlug: string;
  tempPassword: string;
};

/**
 * Tartib: sessiya → rol → Zod → biznes qoida (sinf ruxsati, login bandligi) → auth foydalanuvchisi
 * → profil/a'zolik/sinf (bitta tranzaksiya, RPC ichida ruxsat QAYTA tekshiriladi) → audit.
 * Parol audit logga yozilmaydi.
 */
const createStudent = defineAction({
  name: "student.create",
  roles: STAFF_ROLES,
  input: createStudentSchema,
  rateLimit: { limit: 60, windowMs: 10 * 60_000 },
  handler: async ({ input, user }): Promise<CreatedStudent> => {
    // Sinf foydalanuvchiga ruxsat etilganmi (RLS: o'qituvchi — o'z sinflari)?
    const classes = await manageableClasses();
    const cls = classes.find((c) => c.id === input.classId);
    if (!cls)
      throw new ActionError("VALIDATION", sm.classForbidden, { classId: [sm.classForbidden] });

    const admin = createSupabaseAdminClient();
    if ((await takenLogins(admin, user.organizationId, [input.login])).has(input.login)) {
      throw new ActionError("VALIDATION", sm.loginTakenError, { login: [sm.loginTakenError] });
    }

    const slug = await orgSlug(admin, user.organizationId);
    const fullName = `${input.lastName} ${input.firstName}`;
    const auth = await createAuthUsers(admin, slug, [{ login: input.login, fullName }]);
    if (!auth.ok) {
      if (auth.exists)
        throw new ActionError("VALIDATION", sm.loginTakenError, { login: [sm.loginTakenError] });
      throw new Error(`createUser: ${auth.detail}`);
    }
    const created = auth.users[0]!;

    const write = await createStudentProfiles(admin, user.id, user.organizationId, [
      {
        user_id: created.userId,
        login: input.login,
        first_name: input.firstName,
        last_name: input.lastName,
        class_id: input.classId,
      },
    ]);
    if (!write.applied) {
      await removeAuthUsers(admin, [created.userId]);
      mapStudentRpcError(write.result.error, "create_students");
    }

    revalidatePath("/teacher/students");
    return {
      studentId: created.userId,
      fullName,
      login: input.login,
      className: cls.name,
      orgSlug: slug,
      tempPassword: created.password,
    };
  },
  audit: {
    entityType: "profile",
    entityId: (_i, out) => out.studentId,
    metadata: (input) => ({ login: input.login, classId: input.classId }),
  },
});

export type CreateStudentState = ActionResult<CreatedStudent> | null;

export async function createStudentFormAction(
  _prev: CreateStudentState,
  formData: FormData,
): Promise<CreateStudentState> {
  const get = (k: string) => {
    const v = formData.get(k);
    return typeof v === "string" ? v : "";
  };
  return createStudent({
    lastName: get("lastName"),
    firstName: get("firstName"),
    login: get("login"),
    classId: get("classId"),
  });
}

/* ------------------------------------------------------------------ */
/* Tahrirlash, faollik, soft delete                                    */
/* ------------------------------------------------------------------ */

const updateStudent = defineAction({
  name: "student.update",
  roles: STAFF_ROLES,
  input: updateStudentSchema,
  rateLimit: { limit: 120, windowMs: 10 * 60_000 },
  handler: async ({ input, user }) => {
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin.rpc("update_student", {
      p_actor: user.id,
      p_student: input.studentId,
      p_first_name: input.firstName,
      p_last_name: input.lastName,
      p_class: input.classId,
    });
    if (error) mapStudentRpcError(error, "update_student");
    revalidatePath("/teacher/students");
    return { studentId: input.studentId, change: (data ?? {}) as { [key: string]: Json } };
  },
  audit: {
    entityType: "profile",
    entityId: (_i, out) => out.studentId,
    metadata: (_i, out) => out.change,
  },
});

export type UpdateStudentState = ActionResult<{ studentId: string }> | null;

export async function updateStudentFormAction(
  _prev: UpdateStudentState,
  formData: FormData,
): Promise<UpdateStudentState> {
  const get = (k: string) => {
    const v = formData.get(k);
    return typeof v === "string" ? v : "";
  };
  const res = await updateStudent({
    studentId: get("studentId"),
    lastName: get("lastName"),
    firstName: get("firstName"),
    classId: get("classId"),
  });
  return res.ok ? { ok: true, data: { studentId: res.data.studentId } } : res;
}

const setStudentActive = defineAction({
  name: "student.set_active",
  roles: STAFF_ROLES,
  input: setStudentActiveSchema,
  rateLimit: { limit: 120, windowMs: 10 * 60_000 },
  handler: async ({ input, user }) => {
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin.rpc("set_student_active", {
      p_actor: user.id,
      p_student: input.studentId,
      p_active: input.active,
    });
    if (error) mapStudentRpcError(error, "set_student_active");
    revalidatePath("/teacher/students");
    return { studentId: input.studentId, active: input.active, changed: Boolean(data) };
  },
  audit: {
    entityType: "profile",
    entityId: (_i, out) => out.studentId,
    metadata: (_i, out) => ({ active: out.active, changed: out.changed }),
  },
});

export async function setStudentActiveAction(
  input: SetStudentActiveInput,
): Promise<ActionResult<{ active: boolean }>> {
  const res = await setStudentActive(input);
  return res.ok ? { ok: true, data: { active: res.data.active } } : res;
}

/**
 * Soft delete: profil o'chirilgan deb belgilanadi (natijalar saqlanadi) va auth hisobi
 * muddatsiz bloklanadi — eski sessiya tokenlari ham yangilanmaydi.
 */
const deleteStudent = defineAction({
  name: "student.delete",
  roles: STAFF_ROLES,
  input: studentIdSchema,
  rateLimit: { limit: 60, windowMs: 10 * 60_000 },
  handler: async ({ input, user }) => {
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin.rpc("soft_delete_student", {
      p_actor: user.id,
      p_student: input.studentId,
    });
    if (error) mapStudentRpcError(error, "soft_delete_student");

    const { error: banError } = await admin.auth.admin.updateUserById(input.studentId, {
      ban_duration: "876000h",
    });
    if (banError) throw new Error(`ban: ${banError.code || banError.message}`);

    revalidatePath("/teacher/students");
    return { studentId: input.studentId, changed: Boolean(data) };
  },
  audit: {
    entityType: "profile",
    entityId: (_i, out) => out.studentId,
    metadata: (_i, out) => ({ changed: out.changed }),
  },
});

export async function deleteStudentAction(
  input: StudentIdInput,
): Promise<ActionResult<{ studentId: string }>> {
  const res = await deleteStudent(input);
  return res.ok ? { ok: true, data: { studentId: res.data.studentId } } : res;
}

/* ------------------------------------------------------------------ */
/* Ommaviy import: 1) tekshirish (preview), 2) tasdiqlash (commit)     */
/* ------------------------------------------------------------------ */

const MAX_FILE_BYTES = 1024 * 1024;

const fileSchema = z.object({
  file: z.custom<File>((v) => typeof File !== "undefined" && v instanceof File && v.size > 0, {
    error: im.fileRequired,
  }),
});

async function readTable(file: File): Promise<string[][]> {
  const name = file.name.toLowerCase();
  if (file.size > MAX_FILE_BYTES)
    throw new ActionError("VALIDATION", im.fileTooLarge, { file: [im.fileTooLarge] });
  try {
    if (name.endsWith(".csv"))
      return parseCsv(new TextDecoder("utf-8").decode(await file.arrayBuffer()));
    if (name.endsWith(".xlsx")) return await readXlsx(await file.arrayBuffer());
  } catch (err) {
    if (err instanceof SpreadsheetError)
      throw new ActionError("VALIDATION", err.message, { file: [err.message] });
    throw err;
  }
  throw new ActionError("VALIDATION", im.fileType, { file: [im.fileType] });
}

async function validateRows(
  admin: Admin,
  organizationId: string,
  rows: readonly RawImportRow[],
): Promise<{ valid: ValidImportRow[]; issues: ImportIssue[] }> {
  const classes = await manageableClasses();
  const logins = [
    ...new Set(rows.map((r) => normalizeLogin(r.login)).filter((l) => LOGIN_RE.test(l))),
  ];
  const taken = await takenLogins(admin, organizationId, logins);
  return validateImportRows(rows, { classes, takenLogins: taken });
}

export type ImportPreview = {
  fileName: string;
  rows: RawImportRow[];
  valid: ValidImportRow[];
  issues: ImportIssue[];
};

const previewImport = defineAction({
  name: "students.import_preview",
  roles: STAFF_ROLES,
  input: fileSchema,
  rateLimit: { limit: 30, windowMs: 10 * 60_000 },
  handler: async ({ input, user }): Promise<ImportPreview> => {
    const table = await readTable(input.file);
    const parsed = rowsFromTable(table);
    if (!parsed.ok) throw new ActionError("VALIDATION", parsed.error, { file: [parsed.error] });
    const admin = createSupabaseAdminClient();
    const { valid, issues } = await validateRows(admin, user.organizationId, parsed.rows);
    return { fileName: input.file.name.slice(0, 200), rows: parsed.rows, valid, issues };
  },
  // Faqat o'qish — bazaga hech narsa yozilmaydi.
  audit: false,
});

export type ImportPreviewState = ActionResult<ImportPreview> | null;

export async function previewImportFormAction(
  _prev: ImportPreviewState,
  formData: FormData,
): Promise<ImportPreviewState> {
  return previewImport({ file: formData.get("file") as File });
}

export type ImportResult = {
  created: number;
  orgSlug: string;
  credentials: { fullName: string; className: string; login: string; password: string }[];
  fileBase64: string;
  fileName: string;
};

/**
 * Tasdiqlangan qatorlarni saqlash:
 *  1. Idempotentlik: batchId (mijoz kaliti) bilan partiya yoziladi — ikkinchi so'rov CONFLICT oladi.
 *  2. Qatorlar serverda QAYTA tekshiriladi (mijozdan kelgan "to'g'ri" belgiga ishonilmaydi).
 *  3. Auth foydalanuvchilari yaratiladi (ID oldindan — tarmoq uzilishida qayta urinish xavfsiz);
 *     xato bo'lsa — yaratilganlari o'chiriladi.
 *  4. Profil + a'zolik + sinf — BITTA tranzaksiyada (create_students RPC; javob yo'qolsa natija
 *     tekshiriladi); xato bo'lsa auth o'chiriladi.
 *  5. Login/parollar Excel fayl sifatida faqat shu javobda qaytadi (hech qayerda saqlanmaydi).
 */
const commitImport = defineAction({
  name: "students.import",
  roles: STAFF_ROLES,
  input: commitImportSchema,
  rateLimit: { limit: 10, windowMs: 10 * 60_000 },
  handler: async ({
    input,
    user,
  }): Promise<ImportResult & { batchId: string; classIds: string[] }> => {
    const admin = createSupabaseAdminClient();

    const batchRow = {
      id: input.batchId,
      organization_id: user.organizationId,
      created_by: user.id,
      total: input.rows.length,
    };
    const { result: batchRes, uncertain: batchUncertain } = await retryTransient(
      () => admin.from("student_import_batches").insert(batchRow),
      isTransientPgResult,
    );
    const batchError = batchRes.error;
    // 23505 — shu kalit bilan partiya bor: ikkinchi so'rov. Istisno: o'z urinishimiz noma'lum tugagan
    // bo'lsa, partiyani o'sha urinish yozgan — davom etamiz (ikki marta yaratishdan auth email va
    // login noyobligi baribir himoya qiladi).
    if (batchError?.code === "23505" && !batchUncertain)
      throw new ActionError("CONFLICT", im.alreadyDone);
    if (batchError && batchError.code !== "23505") {
      throw new Error(`student_import_batches: ${batchError.code || batchError.message}`);
    }

    const finish = (status: "completed" | "failed", created: number, error?: string) =>
      admin
        .from("student_import_batches")
        .update({ status, created, error: error?.slice(0, 500) ?? null })
        .eq("id", input.batchId);

    try {
      const { valid, issues } = await validateRows(admin, user.organizationId, input.rows);
      if (issues.length > 0 || valid.length !== input.rows.length) {
        throw new ActionError("BUSINESS_RULE", im.changed);
      }

      const slug = await orgSlug(admin, user.organizationId);
      const auth = await createAuthUsers(
        admin,
        slug,
        valid.map((r) => ({ login: r.login, fullName: `${r.lastName} ${r.firstName}` })),
      );
      if (!auth.ok) {
        if (auth.exists) {
          throw new ActionError("BUSINESS_RULE", `"${auth.login}" — ${sm.loginTakenError}`);
        }
        throw new Error(`createUser(${auth.login}): ${auth.detail}`);
      }

      const byLogin = new Map(auth.users.map((u) => [u.login, u]));
      const write = await createStudentProfiles(
        admin,
        user.id,
        user.organizationId,
        valid.map((r) => ({
          user_id: byLogin.get(r.login)!.userId,
          login: r.login,
          first_name: r.firstName,
          last_name: r.lastName,
          class_id: r.classId,
        })),
      );
      if (!write.applied) {
        // Yozilmagan (yoki holati noma'lum): auth hisoblari o'chiriladi — yozilgan bo'lsa profillar ham CASCADE bilan ketadi.
        await removeAuthUsers(
          admin,
          auth.users.map((u) => u.userId),
        );
        if (write.result.error?.code === "23505")
          throw new ActionError("BUSINESS_RULE", im.changed);
        mapStudentRpcError(write.result.error, "create_students");
      }

      const credentials = valid.map((r) => ({
        lastName: r.lastName,
        firstName: r.firstName,
        className: r.className,
        login: r.login,
        password: byLogin.get(r.login)!.password,
      }));
      const file = await credentialsXlsx(slug, credentials);
      await finish("completed", valid.length);
      revalidatePath("/teacher/students");

      return {
        batchId: input.batchId,
        classIds: [...new Set(valid.map((r) => r.classId))],
        created: valid.length,
        orgSlug: slug,
        credentials: credentials.map((c) => ({
          fullName: `${c.lastName} ${c.firstName}`,
          className: c.className,
          login: c.login,
          password: c.password,
        })),
        fileBase64: Buffer.from(file).toString("base64"),
        fileName: `login-parollar-${slug}-${new Date().toISOString().slice(0, 10)}.xlsx`,
      };
    } catch (err) {
      await finish("failed", 0, err instanceof Error ? err.message : String(err));
      throw err;
    }
  },
  audit: {
    entityType: "student_import",
    entityId: (_i, out) => out.batchId,
    // Parollar audit logga YOZILMAYDI — faqat soni va loginlar.
    metadata: (_i, out) => ({
      created: out.created,
      classIds: out.classIds,
      logins: out.credentials.map((c) => c.login),
    }),
  },
});

export async function commitImportAction(
  input: CommitImportInput,
): Promise<ActionResult<ImportResult>> {
  const res = await commitImport(input);
  if (!res.ok) return res;
  const { created, orgSlug: slug, credentials, fileBase64, fileName } = res.data;
  return { ok: true, data: { created, orgSlug: slug, credentials, fileBase64, fileName } };
}
