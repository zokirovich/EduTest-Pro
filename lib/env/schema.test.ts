import { describe, expect, it } from "vitest";

import { EnvValidationError, parsePublicEnv, parseServerEnv } from "./schema";

const valid = {
  NEXT_PUBLIC_SUPABASE_URL: "https://abcdefghijklmnop.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key-aaaaaaaaaaaaaaaaaaaaaaaa",
  SUPABASE_SERVICE_ROLE_KEY: "service-key-bbbbbbbbbbbbbbbbbbbbbbbb",
};

describe("parseServerEnv", () => {
  it("to'g'ri qiymatlarni qabul qiladi va APP_URL standartini qo'yadi", () => {
    const env = parseServerEnv(valid);
    expect(env.NEXT_PUBLIC_APP_URL).toBe("http://localhost:3000");
    expect(env.UPSTASH_REDIS_REST_URL).toBeUndefined();
  });

  it("yetishmayotgan kalitlarni nomi bilan aytadi", () => {
    try {
      parseServerEnv({ ...valid, SUPABASE_SERVICE_ROLE_KEY: "" });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(EnvValidationError);
      expect((err as EnvValidationError).problems.join("\n")).toContain(
        "SUPABASE_SERVICE_ROLE_KEY",
      );
    }
  });

  it("noto'g'ri URL ni rad etadi", () => {
    expect(() => parseServerEnv({ ...valid, NEXT_PUBLIC_SUPABASE_URL: "supabase" })).toThrow(
      EnvValidationError,
    );
  });

  it("Upstash kalitlari faqat juft holda", () => {
    expect(() =>
      parseServerEnv({ ...valid, UPSTASH_REDIS_REST_URL: "https://x.upstash.io" }),
    ).toThrow(/UPSTASH_REDIS_REST_TOKEN/);
    const ok = parseServerEnv({
      ...valid,
      UPSTASH_REDIS_REST_URL: "https://x.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "tok",
    });
    expect(ok.UPSTASH_REDIS_REST_TOKEN).toBe("tok");
  });

  it("TRUSTED_IP_HEADER: header nomi kichik harfga o'tadi, noto'g'ri qiymat rad etiladi", () => {
    expect(
      parseServerEnv({ ...valid, TRUSTED_IP_HEADER: " CF-Connecting-IP " }).TRUSTED_IP_HEADER,
    ).toBe("cf-connecting-ip");
    expect(parseServerEnv({ ...valid, TRUSTED_IP_HEADER: "" }).TRUSTED_IP_HEADER).toBeUndefined();
    expect(() => parseServerEnv({ ...valid, TRUSTED_IP_HEADER: "x-real-ip: 1.2.3.4" })).toThrow(
      /TRUSTED_IP_HEADER/,
    );
  });

  it("SENTRY_DSN ixtiyoriy, lekin formati tekshiriladi", () => {
    expect(parseServerEnv({ ...valid, SENTRY_DSN: "" }).SENTRY_DSN).toBeUndefined();
    expect(
      parseServerEnv({ ...valid, SENTRY_DSN: "https://abc123@o1.ingest.sentry.io/42" }).SENTRY_DSN,
    ).toBe("https://abc123@o1.ingest.sentry.io/42");
    expect(() => parseServerEnv({ ...valid, SENTRY_DSN: "http://abc@host/42" })).toThrow(
      /SENTRY_DSN/,
    );
    expect(() => parseServerEnv({ ...valid, SENTRY_DSN: "sentry.io" })).toThrow(/SENTRY_DSN/);
  });

  it("service role kaliti NEXT_PUBLIC_ ga qo'yilsa to'xtatadi", () => {
    expect(() =>
      parseServerEnv({ ...valid, NEXT_PUBLIC_LEAK: valid.SUPABASE_SERVICE_ROLE_KEY }),
    ).toThrow(/XAVFLI/);
  });

  it("service va anon kalit bir xil bo'lsa rad etadi", () => {
    expect(() =>
      parseServerEnv({ ...valid, SUPABASE_SERVICE_ROLE_KEY: valid.NEXT_PUBLIC_SUPABASE_ANON_KEY }),
    ).toThrow(EnvValidationError);
  });
});

describe("parsePublicEnv", () => {
  it("service kalitni talab qilmaydi", () => {
    const env = parsePublicEnv({
      NEXT_PUBLIC_SUPABASE_URL: valid.NEXT_PUBLIC_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: valid.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    });
    expect(env).not.toHaveProperty("SUPABASE_SERVICE_ROLE_KEY");
  });
});
