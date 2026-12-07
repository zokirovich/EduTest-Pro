import "server-only";

import { z } from "zod";

import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Ro'yxat sahifasidagi qatorlar soni. */
export const CLASSES_PAGE_SIZE = 20;

const classRow = z.object({
  id: z.string(),
  name: z.string(),
  grade: z.number().nullable(),
  academicYear: z.string(),
  teacherId: z.string().nullable(),
  teacherName: z.string().nullable(),
  students: z.coerce.number(),
});
export type ClassRow = z.infer<typeof classRow>;

const classListSchema = z.object({ total: z.coerce.number(), rows: z.array(classRow) });
export type ClassList = z.infer<typeof classListSchema>;

/** Sinflar (qidiruv + server-side sahifalash). RLS: o'qituvchi — o'ziniki, admin — hammasi. */
export async function listClasses(params: { q?: string; page?: number }): Promise<ClassList> {
  const supabase = await createSupabaseServerClient();
  const page = params.page ?? 1;
  const { data, error } = await supabase.rpc("list_classes", {
    p_search: params.q ?? undefined,
    p_limit: CLASSES_PAGE_SIZE,
    p_offset: (page - 1) * CLASSES_PAGE_SIZE,
  });
  if (error) throw new Error(`list_classes: ${error.code} ${error.message}`);
  return classListSchema.parse(data);
}

export type ClassOption = { id: string; name: string; academicYear: string };

/** Foydalanuvchi o'quvchi qo'sha oladigan sinflar (RLS: admin — barchasi, o'qituvchi — o'zi rahbar). */
export async function manageableClasses(): Promise<ClassOption[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("classes")
    .select("id, name, academic_year")
    .is("deleted_at", null)
    .order("academic_year", { ascending: false })
    .order("name")
    .limit(500);
  if (error) throw new Error(`classes: ${error.code} ${error.message}`);
  return (data ?? []).map((c) => ({ id: c.id, name: c.name, academicYear: c.academic_year }));
}

export type ClassDetail = {
  id: string;
  name: string;
  grade: number | null;
  academicYear: string;
  teacherId: string | null;
  students: number;
};

export async function getClass(classId: string): Promise<ClassDetail | null> {
  if (!z.guid().safeParse(classId).success) return null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("classes")
    .select("id, name, grade, academic_year, teacher_id")
    .eq("id", classId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new Error(`classes: ${error.code} ${error.message}`);
  if (!data) return null;
  // Faqat o'chirilmagan o'quvchilar sanaladi (soft delete qilinganlar sinf tarixida qoladi).
  const { count, error: countError } = await supabase
    .from("class_students")
    .select("student_id, profiles!inner(deleted_at)", { count: "exact", head: true })
    .eq("class_id", data.id)
    .is("profiles.deleted_at", null);
  if (countError) throw new Error(`class_students: ${countError.code} ${countError.message}`);
  const students = count ?? 0;
  return {
    id: data.id,
    name: data.name,
    grade: data.grade,
    academicYear: data.academic_year,
    teacherId: data.teacher_id,
    students,
  };
}

export type StaffOption = { id: string; fullName: string; role: string };

/** Sinf rahbari tanlovi uchun tashkilot xodimlari (faqat admin/owner ko'radi — RLS). */
export async function listStaff(organizationId: string): Promise<StaffOption[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("organization_members")
    .select("user_id, role, profiles!inner(full_name, deleted_at, is_active)")
    .eq("organization_id", organizationId)
    .eq("is_active", true)
    .in("role", ["owner", "admin", "teacher"]);
  if (error) throw new Error(`organization_members: ${error.code} ${error.message}`);
  return (data ?? [])
    .filter((m) => m.profiles && !m.profiles.deleted_at && m.profiles.is_active)
    .map((m) => ({ id: m.user_id, fullName: m.profiles!.full_name, role: m.role }))
    .sort((a, b) => a.fullName.localeCompare(b.fullName, "uz"));
}
