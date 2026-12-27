import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { getRequestMeta } from "@/lib/actions/define-action";
import { isSameOriginJson } from "@/lib/http/action-route";
import { log } from "@/lib/log";
import { captureException } from "@/lib/monitoring/sentry";
import { getRateLimiter } from "@/lib/rate-limit/server";

/**
 * Brauzerdagi xatolar (app/error.tsx) shu yerga yuboriladi: strukturalangan logga yoziladi va
 * SENTRY_DSN berilgan bo'lsa Sentry'ga uzatiladi. Faqat o'z saytimizdan (same-origin JSON),
 * IP bo'yicha cheklangan (daqiqada 10) — begona sayt yoki bot logni to'ldira olmaydi.
 */
const bodySchema = z.strictObject({
  message: z.string().max(500),
  digest: z.string().max(100).optional(),
  path: z.string().max(300).regex(/^\//),
  stack: z.string().max(4000).optional(),
});

export async function POST(request: NextRequest) {
  if (!isSameOriginJson(request)) {
    return NextResponse.json({ ok: false }, { status: 403 });
  }
  const meta = await getRequestMeta();
  const limit = await getRateLimiter().check(`client-error:${meta.ip ?? "unknown"}`, {
    limit: 10,
    windowMs: 60_000,
  });
  if (!limit.allowed) return NextResponse.json({ ok: false }, { status: 429 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false }, { status: 400 });

  const { message, digest, path, stack } = parsed.data;
  const err = Object.assign(new Error(message), { name: "ClientError", stack, digest });
  log.error("client.error", { path, digest, requestId: meta.requestId, err });
  await captureException(err, {
    path,
    tags: { source: "browser" },
    extra: { requestId: meta.requestId, userAgent: meta.userAgent },
  });
  return NextResponse.json({ ok: true });
}
