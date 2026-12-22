import { z } from "zod";

export const markReadSchema = z.strictObject({
  /** Bo'sh/yo'q — hammasi. */
  ids: z.array(z.guid()).max(200).optional(),
});

export const notificationSchema = z.object({
  id: z.string(),
  type: z.string(),
  title: z.string(),
  body: z.string().nullable(),
  link: z.string().nullable(),
  read_at: z.string().nullable(),
  created_at: z.string(),
});
export type NotificationItem = z.infer<typeof notificationSchema>;
