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
    expect(isRetryableRequest(`${URL_BASE}/rest/v1/rpc/create_students`, { method: "POST" })).toBe(
      false,
    );
    expect(isRetryableRequest(`${URL_BASE}/auth/v1/admin/users`, { method: "POST" })).toBe(false);
    expect(
      isRetryableRequest(`${URL_BASE}/auth/v1/admin/users/0b6c1a2e-1111-4111-8111-111111111111`, {
        method: "DELETE",
      }),
    ).toBe(false);
  });

  it("idempotent yozuvlar qayta urinadi: jadvalga PATCH/DELETE, idempotent RPC'lar, auth admin PUT", () => {
    expect(
      isRetryableRequest(`${URL_BASE}/rest/v1/student_import_batches?id=eq.1`, { method: "PATCH" }),
    ).toBe(true);
    expect(
      isRetryableRequest(`${URL_BASE}/rest/v1/exams?organization_id=eq.1`, { method: "DELETE" }),
    ).toBe(true);
    expect(
      isRetryableRequest(`${URL_BASE}/rest/v1/rpc/soft_delete_student`, { method: "POST" }),
    ).toBe(true);
    expect(isRetryableRequest(`${URL_BASE}/rest/v1/rpc/taken_logins`, { method: "POST" })).toBe(
      true,
    );
    expect(
      isRetryableRequest(`${URL_BASE}/auth/v1/admin/users/0b6c1a2e-1111-4111-8111-111111111111`, {
        method: "PUT",
      }),
    ).toBe(true);
  });

  it("RPC nomi aniq solishtiriladi (prefiks yetmaydi)", () => {
    expect(
      isRetryableRequest(`${URL_BASE}/rest/v1/rpc/dashboard_teacher_x`, { method: "POST" }),
    ).toBe(false);
    expect(
      isRetryableRequest(new Request(`${URL_BASE}/rest/v1/rpc/get_exam`, { method: "POST" })),
    ).toBe(true);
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

  it("shlyuz xatosi (503/522) bo'lsa xavfsiz so'rov qayta urinadi", async () => {
    const base = vi
      .fn()
      .mockResolvedValueOnce(new Response("busy", { status: 503 }))
      .mockResolvedValueOnce(new Response("cf", { status: 522 }))
      .mockResolvedValueOnce(ok());
    const f = createRetryingFetch(base, { baseDelayMs: 1 });
    const res = await f(`${URL_BASE}/rest/v1/exams?id=eq.1`, { method: "DELETE" });
    expect(res.status).toBe(200);
    expect(base.mock.calls.length).toBe(3);
  });

  it("shlyuz xatosi INSERT'da qayta yuborilmaydi — javob chaqiruvchiga qaytadi", async () => {
    const base = vi.fn().mockResolvedValue(new Response("busy", { status: 503 }));
    const f = createRetryingFetch(base, { baseDelayMs: 1 });
    const res = await f(`${URL_BASE}/rest/v1/audit_logs`, { method: "POST" });
    expect(res.status).toBe(503);
    expect(base.mock.calls.length).toBe(1);
  });

  it("bekor qilingan (abort) so'rov qayta yuborilmaydi", async () => {
    const ctrl = new AbortController();
    const base = vi.fn(() => {
      ctrl.abort();
      return Promise.reject(netErr());
    });
    const f = createRetryingFetch(base, { baseDelayMs: 1 });
    await expect(f(`${URL_BASE}/rest/v1/profiles`, { signal: ctrl.signal })).rejects.toThrow(
      /fetch failed/,
    );
    expect(base.mock.calls.length).toBe(1);
  });
});
