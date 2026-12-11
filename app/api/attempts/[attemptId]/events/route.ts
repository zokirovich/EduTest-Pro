import type { NextRequest } from "next/server";

import { logFocusLost } from "@/features/exam-taking/server/operations";
import { runJsonAction } from "@/lib/http/action-route";

export const dynamic = "force-dynamic";

/** Anti-cheat: oyna/tabdan chiqish. Tana: { idempotencyKey, clientAt }. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ attemptId: string }> },
) {
  return runJsonAction(request, await params, logFocusLost);
}
