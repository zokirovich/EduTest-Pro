import "server-only";

import { z } from "zod";

import { createSupabaseServerClient } from "@/lib/supabase/server";

export const STUDENTS_PAGE_SIZE = 20;
/** Eksportda bir martada olinadigan eng ko'p qator. */
export const STUDENTS_EXPORT_LIMIT = 1000;

const studentRow = z.object({
  id: z.string(),
  login: z.string(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  fullName: z.string(),
  isActive: z.boolean(),
  mustChangePassword: z.boolean(),
  classId: z.string().nullable(),
  className: z.string().nullable(),
});
export type StudentRow = z.infer<typeof studentRow>;

const studentListSchema = z.object({ total: z.coerce.number(), rows: z.array(studentRow) });
export type StudentList = z.infer<typeof studentListSchema>;

export type StudentFilters = {
  q?: string;
  classId?: string;
  status?: "all" | "active" | "inactive";
};

/** O'quvchilar ro'yxati — RLS ostida (o'qituvchi faqat o'z sinflaridagilarni oladi). */
export async function listStudents(
  filters: StudentFilters,
  paging: { page?: number; pageSize?: number } = {},
): Promise<StudentList> {
  const supabase = await createSupabaseServerClient();
  const pageSize = paging.pageSize ?? STUDENTS_PAGE_SIZE;
  const page = paging.page ?? 1;
  const { data, error } = await supabase.rpc("list_students", {
    p_search: filters.q ?? undefined,
    p_class: filters.classId ?? undefined,
    p_status: filters.status ?? "all",
    p_limit: pageSize,
    p_offset: (page - 1) * pageSize,
  });
  if (error) throw new Error(`list_students: ${error.code} ${error.message}`);
  return studentListSchema.parse(data);
}

export type StudentDetail = {
  id: string;
  login: string;
  firstName: string;
  lastName: string;
  fullName: string;
  isActive: boolean;
  mustChangePassword: boolean;
  classId: string | null;
};

/** Eski yozuvlarda ism/familiya alohida bo'lmasa — full_name'dan ajratiladi ("Familiya Ism"). */
export function splitFullName(fullName: string): { lastName: string; firstName: string } {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length < 2) return { lastName: parts[0] ?? "", firstName: "" };
  return { lastName: parts[0]!, firstName: parts.slice(1).join(" ") };
}

/** PostgREST bitta-bitta bog'lanishni obyekt, ko'pni massiv qilib qaytaradi — ikkalasini qabul qilamiz. */
function firstRel<T>(rel: T | T[] | null | undefined): T | null {
  if (Array.isArray(rel)) return rel[0] ?? null;
  return rel ?? null;
}

export async function getStudent(studentId: string): Promise<StudentDetail | null> {
  if (!z.uuid().safeParse(studentId).success) return null;
  const supabase = await createSupabaseServerClient();
  // RLS: o'qituvchi o'z sinfidan tashqaridagi o'quvchini ko'rmaydi → null → 404.
  const { data, error } = await supabase
    .from("profiles")
    .select(
      "id, login, first_name, last_name, full_name, is_active, must_change_password, deleted_at, organization_members!inner(role), class_students(class_id)",
    )
    .eq("id", studentId)
    .eq("organization_members.role", "student")
    .maybeSingle();
  if (error) throw new Error(`profiles: ${error.code} ${error.message}`);
  if (!data || data.deleted_at) return null;
  const split = splitFullName(data.full_name);
  return {
    id: data.id,
    login: data.login,
    firstName: data.first_name ?? split.firstName,
    lastName: data.last_name ?? split.lastName,
    fullName: data.full_name,
    isActive: data.is_active,
    mustChangePassword: data.must_change_password,
    classId: firstRel(data.class_students)?.class_id ?? null,
  };
}
