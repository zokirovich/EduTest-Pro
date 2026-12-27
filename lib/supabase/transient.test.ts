import { describe, expect, it, vi } from "vitest";

import {
  isRateLimitedAuthError,
  isTransientAuthError,
  isTransientPgResult,
  retryTransient,
  writeVerified,
  type PgResultLike,
} from "./transient";

const noSleep = { sleep: async () => undefined };
const netPg = (): PgResultLike => ({
  error: { code: "", message: "TypeError: fetch failed" },
  status: 0,
});
const okPg = (): PgResultLike => ({ error: null, status: 201 });
const dupPg = (): PgResultLike => ({
  error: { code: "23505", message: "duplicate key" },
  status: 409,
});

describe("isTransientAuthError", () => {
  it("javobsiz va shlyuz xatolari — vaqtinchalik", () => {
    expect(
      isTransientAuthError({ name: "AuthRetryableFetchError", status: 0, message: "fetch failed" }),
    ).toBe(true);
    expect(isTransientAuthError({ name: "AuthRetryableFetchError", status: 503 })).toBe(true);
    expect(isTransientAuthError({ name: "AuthUnknownError" })).toBe(true);
    expect(isTransientAuthError({ name: "AuthApiError", status: 502 })).toBe(true);
  });

  it("429 / over_request_rate_limit — limit oshdi (vaqtinchalik, qayta urinish xavfsiz)", () => {
    expect(isRateLimitedAuthError({ name: "AuthApiError", status: 429 })).toBe(true);
    expect(
      isRateLimitedAuthError({
        name: "AuthApiError",
        status: 400,
        code: "over_request_rate_limit",
      }),
    ).toBe(true);
    expect(
      isRateLimitedAuthError({ name: "AuthApiError", status: 400, code: "invalid_credentials" }),
    ).toBe(false);
    expect(isRateLimitedAuthError(null)).toBe(false);
    expect(isTransientAuthError({ name: "AuthApiError", status: 429 })).toBe(true);
  });

  it("aniq javoblar — vaqtinchalik emas", () => {
    expect(isTransientAuthError(null)).toBe(false);
    expect(isTransientAuthError({ name: "AuthApiError", status: 422, code: "email_exists" })).toBe(
      false,
    );
    expect(
      isTransientAuthError({ name: "AuthApiError", status: 404, code: "user_not_found" }),
    ).toBe(false);
  });
});

describe("isTransientPgResult", () => {
  it("status 0 (tarmoq) va 502/503/504/52x — vaqtinchalik; boshqa xato va muvaffaqiyat — yo'q", () => {
    expect(isTransientPgResult(netPg())).toBe(true);
    expect(isTransientPgResult({ error: { message: "bad gateway" }, status: 502 })).toBe(true);
    expect(isTransientPgResult({ error: { message: "cf" }, status: 522 })).toBe(true);
    expect(isTransientPgResult(dupPg())).toBe(false);
    expect(isTransientPgResult({ error: { code: "42501" }, status: 403 })).toBe(false);
    expect(isTransientPgResult(okPg())).toBe(false);
  });
});

describe("retryTransient", () => {
  it("vaqtinchalik xatodan keyin qayta urinadi; noma'lum urinish bo'lgani belgilanadi", async () => {
    const op = vi.fn().mockResolvedValueOnce(netPg()).mockResolvedValueOnce(okPg());
    const { result, uncertain, attempts } = await retryTransient<PgResultLike>(
      op,
      isTransientPgResult,
      noSleep,
    );
    expect(result.error).toBeNull();
    expect(uncertain).toBe(true);
    expect(attempts).toBe(2);
  });

  it("aniq xatoda qayta urinmaydi", async () => {
    const op = vi.fn().mockResolvedValue(dupPg());
    const { result, uncertain } = await retryTransient<PgResultLike>(
      op,
      isTransientPgResult,
      noSleep,
    );
    expect(result.error?.code).toBe("23505");
    expect(uncertain).toBe(false);
    expect(op.mock.calls.length).toBe(1);
  });

  it("yagona urinish ham vaqtinchalik tugasa — natija noma'lum deb belgilanadi", async () => {
    const op = vi.fn().mockResolvedValue(netPg());
    const { uncertain, attempts } = await retryTransient<PgResultLike>(op, isTransientPgResult, {
      ...noSleep,
      attempts: 1,
    });
    expect(attempts).toBe(1);
    expect(uncertain).toBe(true);
  });

  it("urinishlar soni cheklangan va kutish eksponensial (0.5s → 1s → 2s)", async () => {
    const waits: number[] = [];
    const op = vi.fn().mockResolvedValue(netPg());
    const { uncertain, attempts } = await retryTransient<PgResultLike>(op, isTransientPgResult, {
      sleep: async (ms: number) => {
        waits.push(ms);
      },
    });
    expect(attempts).toBe(4);
    expect(op.mock.calls.length).toBe(4);
    expect(waits).toEqual([500, 1000, 2000]);
    expect(uncertain).toBe(true);
  });
});

describe("writeVerified", () => {
  it("birinchi urinish muvaffaqiyatli — tekshiruv chaqirilmaydi", async () => {
    const verify = vi.fn().mockResolvedValue(true);
    const res = await writeVerified<PgResultLike>(
      vi.fn().mockResolvedValue(okPg()),
      verify,
      noSleep,
    );
    expect(res.applied).toBe(true);
    expect(verify.mock.calls.length).toBe(0);
  });

  it("javob yo'qoldi, lekin yozuv bajarilgan — qayta YUBORILMAYDI (takroriy yozuv yo'q)", async () => {
    const write = vi.fn().mockResolvedValue(netPg());
    const res = await writeVerified<PgResultLike>(write, vi.fn().mockResolvedValue(true), noSleep);
    expect(res.applied).toBe(true);
    expect(write.mock.calls.length).toBe(1);
  });

  it("javob yo'qoldi va yozuv bajarilmagan — qayta yuboriladi", async () => {
    const write = vi.fn().mockResolvedValueOnce(netPg()).mockResolvedValueOnce(okPg());
    const res = await writeVerified<PgResultLike>(write, vi.fn().mockResolvedValue(false), noSleep);
    expect(res.applied).toBe(true);
    expect(write.mock.calls.length).toBe(2);
  });

  it("tekshirib bo'lmadi → qayta yuborildi → takroriy kalit xatosi → tekshiruv: bajarilgan → muvaffaqiyat", async () => {
    const write = vi.fn().mockResolvedValueOnce(netPg()).mockResolvedValueOnce(dupPg());
    const verify = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(true);
    const res = await writeVerified<PgResultLike>(write, verify, noSleep);
    expect(res.applied).toBe(true);
    expect(verify.mock.calls.length).toBe(2);
  });

  it("noma'lum urinishdan keyingi aniq xato, yozuv yo'q — haqiqiy xato qaytadi (holat aniq)", async () => {
    const write = vi.fn().mockResolvedValueOnce(netPg()).mockResolvedValueOnce(dupPg());
    const res = await writeVerified<PgResultLike>(write, vi.fn().mockResolvedValue(false), noSleep);
    expect(res.applied).toBe(false);
    if (!res.applied) {
      expect(res.result.error?.code).toBe("23505");
      expect(res.uncertain).toBe(false);
    }
  });

  it("tarmoq butunlay yo'q — `uncertain` (chaqiruvchi kompensatsiya qiladi)", async () => {
    const write = vi.fn().mockResolvedValue(netPg());
    const res = await writeVerified<PgResultLike>(write, vi.fn().mockResolvedValue(null), noSleep);
    expect(res.applied).toBe(false);
    if (!res.applied) expect(res.uncertain).toBe(true);
    expect(write.mock.calls.length).toBe(4);
  });

  it("aniq xato (noma'lum urinishsiz) — tekshiruvsiz darhol qaytadi", async () => {
    const verify = vi.fn().mockResolvedValue(true);
    const res = await writeVerified<PgResultLike>(
      vi.fn().mockResolvedValue(dupPg()),
      verify,
      noSleep,
    );
    expect(res.applied).toBe(false);
    expect(verify.mock.calls.length).toBe(0);
  });
});
