import type { NextRequest } from "next/server";

import { heartbeat } from "@/features/exam-taking/server/operations";
import { runJsonAction } from "@/lib/http/action-route";

export const dynamic = "force-dynamic";

/** Heartbeat: { sessionId } → server vaqti, deadline, ikki qurilma belgisi. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ attemptId: string }> },
) {
  return runJsonAction(request, await params, heartbeat);
}
