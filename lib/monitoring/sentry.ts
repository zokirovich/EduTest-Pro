import { redact, serializeError } from "@/lib/log";

/**
 * Sentry (ixtiyoriy): xatolarni Sentry'ga yuborish — SDK'siz, Sentry'ning rasmiy HTTP "envelope"
 * API'si orqali (https://develop.sentry.dev/sdk/data-model/envelopes/). Node va Edge'da ishlaydi.
 *
 * Yoqish: serverda SENTRY_DSN o'zgaruvchisini berish (Sentry → Project Settings → Client Keys).
 * Bo'lmasa — hech narsa yuborilmaydi, xato faqat logga yoziladi.
 *
 * Maxfiylik: kontekst `redact` dan o'tadi (parol, token, cookie yashiriladi); so'rov tanasi,
 * cookie va header'lar yuborilmaydi — faqat yo'l (path), metod va xato.
 */

export type SentryDsn = { endpoint: string; publicKey: string; projectId: string };

/** https://<kalit>@o123.ingest.sentry.io/456 → envelope manzili va kalit. Noto'g'ri bo'lsa null. */
export function parseDsn(dsn: string | undefined | null): SentryDsn | null {
  if (!dsn) return null;
  try {
    const url = new URL(dsn);
    const projectId = url.pathname.replace(/^\/+|\/+$/g, "");
    if (url.protocol !== "https:" || !url.username || !/^\d+$/.test(projectId)) return null;
    return {
      endpoint: `https://${url.host}/api/${projectId}/envelope/`,
      publicKey: url.username,
      projectId,
    };
  } catch {
    return null;
  }
}

type Frame = {
  function?: string;
  filename?: string;
  lineno?: number;
  colno?: number;
  in_app?: boolean;
};

/** V8 stack matnidan Sentry kadrlari (eng ichkisi oxirida — Sentry tartibi). */
export function parseStack(stack: string | undefined): Frame[] {
  if (!stack) return [];
  const frames: Frame[] = [];
  for (const line of stack.split("\n").slice(1, 40)) {
    const m = /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/.exec(line);
    if (!m) continue;
    const filename = m[2]!;
    frames.push({
      function: m[1] || "<anonymous>",
      filename,
      lineno: Number(m[3]),
      colno: Number(m[4]),
      in_app: !filename.includes("node_modules") && !filename.startsWith("node:"),
    });
  }
  return frames.reverse();
}

export type CaptureContext = {
  /** Masalan "/teacher/results" — URL parametrlarisiz yo'l. */
  path?: string;
  method?: string;
  tags?: Record<string, string>;
  extra?: Record<string, unknown>;
  level?: "error" | "warning";
};

/** Sentry event obyektini quradi (sof funksiya — test qilinadi). */
export function buildEvent(err: unknown, ctx: CaptureContext, now = new Date()) {
  const e = serializeError(err);
  const environment = process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "development";
  const release = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12);
  return {
    event_id: crypto.randomUUID().replace(/-/g, ""),
    timestamp: now.getTime() / 1000,
    platform: "node",
    level: ctx.level ?? "error",
    environment,
    ...(release ? { release } : {}),
    server_name: "edutest-pro",
    transaction: ctx.path,
    tags: { ...(ctx.method ? { method: ctx.method } : {}), ...ctx.tags },
    exception: {
      values: [
        {
          type: String(e.name ?? "Error"),
          value: String(e.message ?? ""),
          stacktrace: { frames: parseStack(typeof e.stack === "string" ? e.stack : undefined) },
        },
      ],
    },
    extra: redact({
      ...ctx.extra,
      ...(e.digest ? { digest: e.digest } : {}),
      ...(e.code ? { code: e.code } : {}),
    }),
  };
}

/**
 * Xatoni Sentry'ga yuboradi. Hech qachon xato tashlamaydi va 3 soniyadan ortiq kutmaydi —
 * monitoring ishlamay qolsa ham asosiy so'rov buzilmasligi kerak. Yuborilgan bo'lsa event_id.
 */
export async function captureException(
  err: unknown,
  ctx: CaptureContext = {},
  dsnValue: string | undefined = process.env.SENTRY_DSN,
): Promise<string | null> {
  const dsn = parseDsn(dsnValue);
  if (!dsn) return null;
  try {
    const event = buildEvent(err, ctx);
    const body = [
      JSON.stringify({ event_id: event.event_id, sent_at: new Date().toISOString() }),
      JSON.stringify({ type: "event" }),
      JSON.stringify(event),
    ].join("\n");
    const res = await fetch(dsn.endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/x-sentry-envelope",
        "x-sentry-auth": `Sentry sentry_version=7, sentry_client=edutest-pro/1.0, sentry_key=${dsn.publicKey}`,
      },
      body,
      signal: AbortSignal.timeout(3000),
      cache: "no-store",
    });
    return res.ok ? event.event_id : null;
  } catch {
    return null;
  }
}

export function sentryEnabled(dsnValue: string | undefined = process.env.SENTRY_DSN): boolean {
  return parseDsn(dsnValue) !== null;
}
