import { afterEach, describe, expect, it, vi } from "vitest";

import {
  isServiceUnavailableError,
  ServiceUnavailableError,
  UNAVAILABLE_DIGEST,
} from "@/lib/errors/unavailable";
import { summarizeHealth, type HealthInputs } from "@/lib/health-summary";
import { formatLogLine, redact, serializeError } from "@/lib/log";

import { buildEvent, captureException, parseDsn, parseStack } from "./sentry";

describe("log: strukturalangan JSON", () => {
  it("bitta qator JSON: vaqt, daraja, hodisa, kontekst", () => {
    const line = formatLogLine("info", "exam.saved", { examId: "e1", count: 3 });
    expect(line).not.toContain("\n");
    const obj = JSON.parse(line);
    expect(obj).toMatchObject({ level: "info", event: "exam.saved", examId: "e1", count: 3 });
    expect(Date.parse(obj.ts)).not.toBeNaN();
  });

  it("maxfiy maydonlar yashiriladi (ichma-ich ham)", () => {
    const obj = JSON.parse(
      formatLogLine("warn", "x", {
        password: "Parol123",
        user: { login: "aziz", accessToken: "eyJ...", cookie: "sb=..." },
        headers: { Authorization: "Bearer abc" },
        serviceRoleKey: "s3cr3t",
        apiKey: "k",
      }),
    );
    expect(obj.password).toBe("[yashirilgan]");
    expect(obj.user.login).toBe("aziz");
    expect(obj.user.accessToken).toBe("[yashirilgan]");
    expect(obj.user.cookie).toBe("[yashirilgan]");
    expect(obj.headers.Authorization).toBe("[yashirilgan]");
    expect(obj.serviceRoleKey).toBe("[yashirilgan]");
    expect(obj.apiKey).toBe("[yashirilgan]");
    expect(JSON.stringify(obj)).not.toMatch(/Parol123|s3cr3t|Bearer abc/);
  });

  it("err maydoni: nomi, matni, stack va kodi", () => {
    const err = Object.assign(new Error("ulanib bo'lmadi"), { code: "ECONNRESET" });
    const obj = JSON.parse(formatLogLine("error", "db.failed", { err }));
    expect(obj.err).toMatchObject({
      name: "Error",
      message: "ulanib bo'lmadi",
      code: "ECONNRESET",
    });
    expect(obj.err.stack).toContain("ulanib bo'lmadi");
  });

  it("aylanma havola va juda uzun matn logni buzmaydi", () => {
    const a: Record<string, unknown> = { name: "a" };
    a.self = a;
    expect(redact(a)).toEqual({ name: "a", self: "[aylanma]" });
    const long = redact("x".repeat(5000)) as string;
    expect(long.length).toBeLessThan(2100);
    expect(serializeError("oddiy matn")).toEqual({ message: "oddiy matn" });
  });
});

describe("Sentry", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("DSN tahlili: envelope manzili, kalit, loyiha", () => {
    expect(parseDsn("https://abc123@o9.ingest.sentry.io/4567")).toEqual({
      endpoint: "https://o9.ingest.sentry.io/api/4567/envelope/",
      publicKey: "abc123",
      projectId: "4567",
    });
    expect(parseDsn(undefined)).toBeNull();
    expect(parseDsn("")).toBeNull();
    expect(parseDsn("http://abc@o9.ingest.sentry.io/4567")).toBeNull();
    expect(parseDsn("https://o9.ingest.sentry.io/4567")).toBeNull();
    expect(parseDsn("https://abc@o9.ingest.sentry.io/loyiha")).toBeNull();
    expect(parseDsn("bu-dsn-emas")).toBeNull();
  });

  it("stack kadrlari: Sentry tartibida (ichkisi oxirida), node_modules in_app=false", () => {
    const frames = parseStack(
      [
        "Error: x",
        "    at saveAnswer (/app/features/exam-taking/server/operations.ts:42:11)",
        "    at async run (/app/node_modules/next/dist/server.js:10:5)",
      ].join("\n"),
    );
    expect(frames).toHaveLength(2);
    expect(frames[1]).toMatchObject({
      function: "saveAnswer",
      lineno: 42,
      colno: 11,
      in_app: true,
    });
    expect(frames[0]!.in_app).toBe(false);
  });

  it("event: xato turi/matni, yo'l, teglar; maxfiy extra yashiriladi", () => {
    const ev = buildEvent(new TypeError("yomon"), {
      path: "/teacher/results",
      method: "GET",
      extra: { token: "abc", examId: "e1" },
    });
    expect(ev.event_id).toMatch(/^[0-9a-f]{32}$/);
    expect(ev.exception.values[0]).toMatchObject({ type: "TypeError", value: "yomon" });
    expect(ev.transaction).toBe("/teacher/results");
    expect(ev.tags).toMatchObject({ method: "GET" });
    expect(ev.extra).toMatchObject({ token: "[yashirilgan]", examId: "e1" });
  });

  it("DSN yo'q — hech narsa yuborilmaydi", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await captureException(new Error("x"), {}, undefined)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("DSN bor — envelope to'g'ri manzil va sarlavha bilan yuboriladi", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const id = await captureException(
      new Error("xato"),
      { path: "/x" },
      "https://k1@o1.ingest.sentry.io/7",
    );
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://o1.ingest.sentry.io/api/7/envelope/");
    expect((init.headers as Record<string, string>)["x-sentry-auth"]).toContain("sentry_key=k1");
    const lines = String(init.body).split("\n");
    expect(lines).toHaveLength(3);
    expect(JSON.parse(lines[1]!)).toEqual({ type: "event" });
    expect(JSON.parse(lines[2]!).exception.values[0].value).toBe("xato");
  });

  it("Sentry ishlamasa ham xato tashlamaydi", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new TypeError("fetch failed"))),
    );
    await expect(
      captureException(new Error("x"), {}, "https://k1@o1.ingest.sentry.io/7"),
    ).resolves.toBeNull();
  });
});

describe("ServiceUnavailableError", () => {
  it("digest orqali production'da ham taniladi", () => {
    const err = new ServiceUnavailableError("auth.getUser");
    expect(err.digest).toBe(UNAVAILABLE_DIGEST);
    expect(isServiceUnavailableError(err)).toBe(true);
    // Next.js xato chegarasiga faqat digest yetib boradi
    expect(isServiceUnavailableError({ digest: UNAVAILABLE_DIGEST })).toBe(true);
    expect(isServiceUnavailableError(new Error("boshqa"))).toBe(false);
    expect(isServiceUnavailableError(null)).toBe(false);
  });
});

describe("health: summarizeHealth", () => {
  const base: HealthInputs = {
    authOk: true,
    dbOk: true,
    latencyMs: 120,
    redis: true,
    sentry: false,
    demoOrg: false,
    production: true,
    version: "abc1234",
    now: new Date("2026-12-27T10:00:00Z"),
  };

  it("hammasi joyida — ok, ogohlantirishsiz", () => {
    expect(summarizeHealth(base)).toEqual({
      status: "ok",
      env: "ok",
      supabase: "ok",
      database: "ok",
      supabaseLatencyMs: 120,
      rateLimit: "redis",
      errorTracking: "off",
      warnings: [],
      version: "abc1234",
      checkedAt: "2026-12-27T10:00:00.000Z",
    });
  });

  it("auth yoki baza javob bermasa — degraded", () => {
    expect(summarizeHealth({ ...base, authOk: false }).status).toBe("degraded");
    expect(summarizeHealth({ ...base, authOk: false }).supabaseLatencyMs).toBeNull();
    expect(summarizeHealth({ ...base, dbOk: false })).toMatchObject({
      status: "degraded",
      database: "unreachable",
    });
  });

  it("production'da Upstash yo'q va demo maktab bor — ogohlantirishlar (status o'zgarmaydi)", () => {
    const r = summarizeHealth({ ...base, redis: false, demoOrg: true });
    expect(r.status).toBe("ok");
    expect(r.warnings).toEqual(["rate_limit_memory", "demo_org_present"]);
  });

  it("development'da ogohlantirish yo'q", () => {
    expect(
      summarizeHealth({ ...base, production: false, redis: false, demoOrg: true }).warnings,
    ).toEqual([]);
  });

  it("javobda maxfiy so'zlar yo'q (E2E home.spec bilan bir xil qoida)", () => {
    const r = summarizeHealth({ ...base, redis: false, demoOrg: true, sentry: true });
    expect(JSON.stringify(r)).not.toMatch(/service|secret|key/i);
  });
});
