import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";

import {
  studentDashboardSchema,
  teacherDashboardSchema,
  type StudentDashboard,
  type TeacherDashboard,
} from "../schemas";

/**
 * Dashboard ma'lumotlari foydalanuvchi sessiyasi bilan (RLS ostida) olinadi —
 * SQL funksiyalari SECURITY INVOKER, ya'ni service role ishlatilmaydi.
 */
export async function getTeacherDashboard(): Promise<TeacherDashboard> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("dashboard_teacher");
  if (error) throw new Error(`dashboard_teacher: ${error.code} ${error.message}`);
  return teacherDashboardSchema.parse(data);
}

export async function getStudentDashboard(): Promise<StudentDashboard> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("dashboard_student");
  if (error) throw new Error(`dashboard_student: ${error.code} ${error.message}`);
  return studentDashboardSchema.parse(data);
}
