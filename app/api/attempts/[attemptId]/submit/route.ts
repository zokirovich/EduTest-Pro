import type { NextRequest } from "next/server";

import { submitAttempt } from "@/features/exam-taking/server/operations";
import { runJsonAction } from "@/lib/http/action-route";

export const dynamic = "force-dynamic";

/** Topshirish (idempotent). Tana: {}. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ attemptId: string }> },
) {
  return runJsonAction(request, await params, submitAttempt);
}
