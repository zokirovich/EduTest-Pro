import { NextResponse, type NextRequest } from "next/server";

import type { ActionErrorCode, ActionResult } from "@/lib/actions/errors";
import { failure } from "@/lib/actions/errors";

const STATUS: Record<ActionErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  VALIDATION: 400,
  RATE_LIMITED: 429,
  NOT_FOUND: 404,
  CONFLICT: 409,
  BUSINESS_RULE: 422,
  INTERNAL: 500,
};

export function httpStatusFor(result: ActionResult<unknown>): number {
  return result.ok ? 200 : STATUS[result.error.code];
}

/**
 * CSRF himoyasi: Server Action'lardagi kabi faqat o'z saytimizdan kelgan so'rov qabul qilinadi.
 * Brauzer boshqa saytdan yuborilgan so'rovga `Origin` (yoki `Sec-Fetch-Site: cross-site`) qo'yadi;
 * JSON kontent turi talab qilinadi — oddiy HTML forma uni yubora olmaydi.
 */
export function isSameOriginJson(request: NextRequest): boolean {
  const type = request.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("application/json")) return false;
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return false;
  const origin = request.headers.get("origin");
  if (origin) {
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    try {
      if (!host || new URL(origin).host !== host) return false;
    } catch {
      return false;
    }
  }
  return true;
}

/** JSON so'rovni action'ga uzatadi; natija HTTP holat kodi bilan qaytadi, hech qachon keshlanmaydi. */
export async function runJsonAction<T>(
  request: NextRequest,
  params: Record<string, string>,
  action: (input: never) => Promise<ActionResult<T>>,
): Promise<NextResponse> {
  const headers = { "Cache-Control": "no-store" };
  if (!isSameOriginJson(request)) {
    return NextResponse.json(failure("FORBIDDEN"), { status: 403, headers });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(failure("VALIDATION"), { status: 400, headers });
  }
  const input = { ...(typeof body === "object" && body !== null ? body : {}), ...params };
  const result = await action(input as never);
  return NextResponse.json(result, { status: httpStatusFor(result), headers });
}
