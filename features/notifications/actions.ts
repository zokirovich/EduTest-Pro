"use server";

import type { ActionResult } from "@/lib/actions/errors";

import { markNotificationsRead } from "./server/operations";

export async function markNotificationsReadAction(
  ids?: string[],
): Promise<ActionResult<{ updated: number }>> {
  return markNotificationsRead(ids && ids.length > 0 ? { ids } : {});
}
