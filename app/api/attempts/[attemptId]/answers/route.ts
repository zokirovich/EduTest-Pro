import type { NextRequest } from "next/server";

import { saveAnswer } from "@/features/exam-taking/server/operations";
import { runJsonAction } from "@/lib/http/action-route";

export const dynamic = "force-dynamic";

/** Javobni saqlash: { attemptQuestionId, optionId, clientSeq, idempotencyKey }. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ attemptId: string }> },
) {
  return runJsonAction(request, await params, saveAnswer);
}
