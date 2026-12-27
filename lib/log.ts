/**
 * Strukturalangan log: har yozuv — bitta qator JSON (Vercel va boshqa log tizimlari maydonlar
 * bo'yicha qidira oladi). Node va Edge muhitida bir xil ishlaydi (faqat console).
 *
 *   log.error("action.failed", { action: "exam.save", userId, err })
 *   → {"ts":"...","level":"error","event":"action.failed","action":"exam.save","userId":"...","err":{...}}
 *
 * Maxfiy ma'lumot hech qachon logga tushmasligi uchun nomi parol, token, kalit, cookie va
 * shunga o'xshash maydonlar avtomatik "[yashirilgan]" bilan almashtiriladi (ichma-ich ham).
 */

export type LogLevel = "debug" | "info" | "warn" | "error";
export type LogContext = Record<string, unknown>;

const SECRET_KEY =
  /pass(word)?|parol|secret|token|api[-_]?key|authorization|cookie|session|jwt|dsn|service[-_]?role/i;
const MAX_DEPTH = 5;
const MAX_STRING = 2000;

/** Xato obyektini JSON'ga yaroqli ko'rinishga keltiradi (stack bilan, qisqartirilgan). */
export function serializeError(err: unknown): Record<string, unknown> {
  if (err instanceof Error) {
    const out: Record<string, unknown> = {
      name: err.name,
      message: err.message.slice(0, MAX_STRING),
    };
    if (err.stack) out.stack = err.stack.slice(0, 4000);
    const extra = err as Error & { code?: unknown; digest?: unknown; status?: unknown };
    if (extra.code !== undefined) out.code = extra.code;
    if (extra.digest !== undefined) out.digest = extra.digest;
    if (extra.status !== undefined) out.status = extra.status;
    return out;
  }
  return { message: String(err).slice(0, MAX_STRING) };
}

/** Maxfiy maydonlarni yashiradi, uzun matnlarni qisqartiradi, aylanma havolalardan himoyalaydi. */
export function redact(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string")
    return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Error) return redact(serializeError(value), depth, seen);
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== "object") return String(value);
  if (seen.has(value)) return "[aylanma]";
  if (depth >= MAX_DEPTH) return "[chuqur]";
  seen.add(value);
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1, seen));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = SECRET_KEY.test(k) ? "[yashirilgan]" : redact(v, depth + 1, seen);
  }
  return out;
}

const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

function minLevel(): LogLevel {
  const v = (typeof process !== "undefined" ? process.env.LOG_LEVEL : undefined)?.toLowerCase();
  if (v === "debug" || v === "info" || v === "warn" || v === "error") return v;
  return process.env.NODE_ENV === "test" ? "warn" : "info";
}

/** Bitta log qatorini quradi (testlar uchun alohida). */
export function formatLogLine(level: LogLevel, event: string, context: LogContext = {}): string {
  const { err, ...rest } = context;
  const payload: Record<string, unknown> = {
    ts: new Date().toISOString(),
    level,
    event,
    ...(redact(rest) as Record<string, unknown>),
  };
  if (err !== undefined) payload.err = redact(serializeError(err));
  try {
    return JSON.stringify(payload);
  } catch {
    return JSON.stringify({
      ts: payload.ts,
      level,
      event,
      note: "kontekstni JSON'ga aylantirib bo'lmadi",
    });
  }
}

function write(level: LogLevel, event: string, context?: LogContext) {
  if (ORDER[level] < ORDER[minLevel()]) return;
  const line = formatLogLine(level, event, context);
  /* eslint-disable no-console -- yagona log chiqish nuqtasi */
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
  /* eslint-enable no-console */
}

export const log = {
  debug: (event: string, context?: LogContext) => write("debug", event, context),
  info: (event: string, context?: LogContext) => write("info", event, context),
  warn: (event: string, context?: LogContext) => write("warn", event, context),
  error: (event: string, context?: LogContext) => write("error", event, context),
};
