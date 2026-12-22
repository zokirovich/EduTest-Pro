import "server-only";

import { defineAction } from "@/lib/actions/define-action";
import { createSupabaseServerClient } from "@/lib/supabase/server";

import { markReadSchema } from "../schemas";

/** O'qildi deb belgilash: sessiya → rol (har qanday) → Zod → RPC (faqat o'ziniki) → audit. */
export const markNotificationsRead = defineAction({
  name: "notifications.mark_read",
  roles: ["owner", "admin", "teacher", "student"],
  input: markReadSchema,
  rateLimit: { limit: 60, windowMs: 60_000 },
  handler: async ({ input }) => {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("mark_notifications_read", {
      p_ids: input.ids && input.ids.length > 0 ? input.ids : undefined,
    });
    if (error) throw new Error(`mark_notifications_read: ${error.code} ${error.message}`);
    return { updated: Number(data ?? 0) };
  },
  audit: {
    entityType: "notification",
    entityId: (i) => (i.ids && i.ids.length === 1 ? (i.ids[0] ?? null) : null),
    metadata: (i, out) => ({ all: !i.ids || i.ids.length === 0, count: out.updated }),
  },
});
