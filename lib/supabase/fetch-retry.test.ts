import { describe, expect, it, vi } from "vitest";

import { createRetryingFetch, isRetryableRequest } from "./fetch-retry";

const URL_BASE = "https://x.supabase.co";
const ok = () => new Response("{}", { status: 200 });
const netErr = () => new TypeError("fetch failed");

describe("isRetryableRequest", () => {
  it("o'qish so'rovlari va faqat o'qiydigan RPC'lar qayta urinadi", () => {
    expect(isRetryableRequest(`${URL_BASE}/rest/v1/profiles?select=*`)).toBe(true);
    expect(
      isRetryableRequest(`${URL_BASE}/rest/v1/rpc/resolve_login_email`, { method: "POST" }),
    ).toBe(true);
    expect(
      isRetryableRequest(`${URL_BASE}/rest/v1/rpc/dashboard_teacher`, { method: "POST" }),
    ).toBe(true);
  });

  it("yozuvchi so'rovlar qayta yuborilmaydi", () => {
    expect(
      isRetryableRequest(`${URL_BASE}/rest/v1/rpc/auth_throttle_hit`, { method: "POST" }),
    ).toBe(false);
    expect(isRetryableRequest(`${URL_BASE}/rest/v1/rpc/grade_attempt`, { method: "POST" })).toBe(
      false,
    );
    expect(isRetryableRequest(`${URL_BASE}/rest/v1/audit_logs`, { method: "POST" })).toBe(false);
    expect(
      isRetryableRequest(`${URL_BASE}/auth/v1/token?grant_type=password`, { method: "POST" }),
    ).toBe(false);
  });
});

describe("createRetryingFetch", () => {
  it("tarmoq uzilsa qayta urinadi va muvaffaqiyatli javob qaytaradi", async () => {
    const base = vi.fn().mockRejectedValueOnce(netErr()).mockResolvedValueOnce(ok());
    const f = createRetryingFetch(base, { baseDelayMs: 1 });
    const res = await f(`${URL_BASE}/rest/v1/rpc/resolve_login_email`, { method: "POST" });
    expect(res.status).toBe(200);
    expect(base.mock.calls.length).toBe(2);
  });

  it("urinishlar tugasa asl xatoni tashlaydi", async () => {
    const base = vi.fn().mockRejectedValue(netErr());
    const f = createRetryingFetch(base, { retries: 2, baseDelayMs: 1 });
    await expect(f(`${URL_BASE}/rest/v1/profiles`)).rejects.toThrow(/fetch failed/);
    expect(base.mock.calls.length).toBe(3);
  });

  it("yozuvchi so'rov uzilsa qayta yubormaydi (ikki marta bajarilmasin)", async () => {
    const base = vi.fn().mockRejectedValue(netErr());
    const f = createRetryingFetch(base, { baseDelayMs: 1 });
    await expect(
      f(`${URL_BASE}/rest/v1/rpc/auth_throttle_hit`, { method: "POST" }),
    ).rejects.toThrow();
    expect(base.mock.calls.length).toBe(1);
  });

  it("HTTP xato javobini (masalan 500) qayta urinmaydi — u tarmoq xatosi emas", async () => {
    const base = vi.fn().mockResolvedValue(new Response("err", { status: 500 }));
    const f = createRetryingFetch(base, { baseDelayMs: 1 });
    const res = await f(`${URL_BASE}/rest/v1/profiles`);
    expect(res.status).toBe(500);
    expect(base.mock.calls.length).toBe(1);
  });
});
