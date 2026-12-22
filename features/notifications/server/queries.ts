import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";

import { notificationSchema, type NotificationItem } from "../schemas";

export const NOTIFICATIONS_LIMIT = 15;

/** Foydalanuvchining so'nggi bildirishnomalari va o'qilmaganlar soni (RLS: faqat o'ziniki). */
export async function myNotifications(): Promise<{ items: NotificationItem[]; unread: number }> {
  const supabase = await createSupabaseServerClient();
  const [list, unread] = await Promise.all([
    supabase
      .from("notifications")
      .select("id, type, title, body, link, read_at, created_at")
      .order("created_at", { ascending: false })
      .limit(NOTIFICATIONS_LIMIT),
    supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
  ]);
  // Bildirishnoma — ikkinchi darajali: xato bo'lsa sahifa yiqilmaydi, qo'ng'iroqcha bo'sh ko'rinadi.
  if (list.error || unread.error) {
    console.error("[notifications] o'qib bo'lmadi", {
      list: list.error?.code ?? null,
      unread: unread.error?.code ?? null,
    });
    return { items: [], unread: 0 };
  }
  return { items: notificationSchema.array().parse(list.data ?? []), unread: unread.count ?? 0 };
}
