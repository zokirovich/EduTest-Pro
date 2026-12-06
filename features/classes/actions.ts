"use server";

import { revalidatePath } from "next/cache";

import { ActionError, defineAction, type ActionResult } from "@/lib/actions/define-action";
import { ADMIN_ROLES } from "@/lib/auth/types";
import { messages } from "@/lib/i18n";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

import {
  classIdSchema,
  createClassSchema,
  updateClassSchema,
  type ClassIdInput,
  type CreateClassInput,
  type UpdateClassInput,
} from "./schemas";

const m = messages.classes;

type PgError = { code?: string; message?: string; hint?: string; details?: string } | null;

/** Postgres cheklov xatolarini foydalanuvchiga tushunarli maydon xatosiga aylantiradi. */
function mapClassError(error: PgError): never {
  if (error?.code === "23505") {
    throw new ActionError("VALIDATION", m.nameTaken, { name: [m.nameTaken] });
  }
  if (error?.hint === "class_teacher_invalid") {
    throw new ActionError("VALIDATION", m.teacherInvalid, { teacherId: [m.teacherInvalid] });
  }
  if (error?.code === "42501") throw new ActionError("FORBIDDEN");
  throw new Error(`classes: ${error?.code || error?.message || "unknown"}`);
}

/**
 * Sinf yaratish. Tartib (defineAction): sessiya → rol (owner/admin) → Zod → biznes qoida → audit.
 * Yozish foydalanuvchi sessiyasi bilan (RLS: classes_insert — faqat admin), sinf rahbari esa
 * trigger orqali tekshiriladi (shu tashkilotning faol xodimi).
 */
const createClass = defineAction({
  name: "class.create",
  roles: ADMIN_ROLES,
  input: createClassSchema,
  rateLimit: { limit: 60, windowMs: 10 * 60_000 },
  handler: async ({ input, user }) => {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("classes")
      .insert({
        organization_id: user.organizationId,
        name: input.name,
        grade: input.grade ?? null,
        academic_year: input.academicYear,
        teacher_id: input.teacherId ?? null,
      })
      .select("id, name")
      .single();
    if (error || !data) mapClassError(error);
    revalidatePath("/teacher/classes");
    return { id: data.id, name: data.name };
  },
  audit: {
    entityType: "class",
    entityId: (_i, out) => out.id,
    metadata: (input) => ({
      name: input.name,
      academicYear: input.academicYear,
      teacherId: input.teacherId ?? null,
    }),
  },
});

const updateClass = defineAction({
  name: "class.update",
  roles: ADMIN_ROLES,
  input: updateClassSchema,
  rateLimit: { limit: 120, windowMs: 10 * 60_000 },
  handler: async ({ input, user }) => {
    const supabase = await createSupabaseServerClient();
    const { data: before } = await supabase
      .from("classes")
      .select("name, grade, academic_year, teacher_id")
      .eq("id", input.classId)
      .eq("organization_id", user.organizationId)
      .is("deleted_at", null)
      .maybeSingle();
    if (!before) throw new ActionError("NOT_FOUND", m.notFound);

    const { data, error } = await supabase
      .from("classes")
      .update({
        name: input.name,
        grade: input.grade ?? null,
        academic_year: input.academicYear,
        teacher_id: input.teacherId ?? null,
      })
      .eq("id", input.classId)
      .eq("organization_id", user.organizationId)
      .select("id")
      .maybeSingle();
    if (error) mapClassError(error);
    if (!data) throw new ActionError("NOT_FOUND", m.notFound);

    revalidatePath("/teacher/classes");
    return {
      id: data.id,
      before: {
        name: before.name,
        grade: before.grade,
        academicYear: before.academic_year,
        teacherId: before.teacher_id,
      },
    };
  },
  audit: {
    entityType: "class",
    entityId: (_i, out) => out.id,
    metadata: (input, out) => ({
      before: out.before,
      after: {
        name: input.name,
        grade: input.grade ?? null,
        academicYear: input.academicYear,
        teacherId: input.teacherId ?? null,
      },
    }),
  },
});

/**
 * Sinfni soft delete. RPC ichida qayta tekshiriladi: amal bajaruvchi shu tashkilot admini,
 * sinfda (o'chirilmagan) o'quvchi yo'q. Takroriy so'rov xatosiz (idempotent).
 */
const deleteClass = defineAction({
  name: "class.delete",
  roles: ADMIN_ROLES,
  input: classIdSchema,
  rateLimit: { limit: 60, windowMs: 10 * 60_000 },
  handler: async ({ input, user }) => {
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin.rpc("soft_delete_class", {
      p_actor: user.id,
      p_class: input.classId,
    });
    if (error) {
      if (error.hint === "class_not_empty") {
        throw new ActionError(
          "BUSINESS_RULE",
          m.notEmpty.replace("{count}", error.details || "bir necha"),
        );
      }
      if (error.code === "42501") throw new ActionError("NOT_FOUND", m.notFound);
      throw new Error(`soft_delete_class: ${error.code || error.message}`);
    }
    revalidatePath("/teacher/classes");
    return { id: input.classId, changed: Boolean(data) };
  },
  audit: {
    entityType: "class",
    entityId: (_i, out) => out.id,
    metadata: (_i, out) => ({ changed: out.changed }),
  },
});

/* ------------------------------------------------------------------ */
/* Formalar uchun (useActionState) eksportlar                           */
/* ------------------------------------------------------------------ */

export type ClassFormState = ActionResult<{ id: string }> | null;

function formToClassInput(formData: FormData) {
  const str = (k: string) => {
    const v = formData.get(k);
    return typeof v === "string" ? v : undefined;
  };
  return {
    name: str("name") ?? "",
    grade: str("grade") ?? "",
    academicYear: str("academicYear") ?? "",
    teacherId: str("teacherId") ?? "",
  };
}

export async function createClassFormAction(
  _prev: ClassFormState,
  formData: FormData,
): Promise<ClassFormState> {
  const res = await createClass(formToClassInput(formData) as CreateClassInput);
  return res.ok ? { ok: true, data: { id: res.data.id } } : res;
}

export async function updateClassFormAction(
  _prev: ClassFormState,
  formData: FormData,
): Promise<ClassFormState> {
  const classId = formData.get("classId");
  const res = await updateClass({
    classId: typeof classId === "string" ? classId : "",
    ...formToClassInput(formData),
  } as UpdateClassInput);
  return res.ok ? { ok: true, data: { id: res.data.id } } : res;
}

export async function deleteClassAction(
  input: ClassIdInput,
): Promise<ActionResult<{ id: string }>> {
  const res = await deleteClass(input);
  return res.ok ? { ok: true, data: { id: res.data.id } } : res;
}
