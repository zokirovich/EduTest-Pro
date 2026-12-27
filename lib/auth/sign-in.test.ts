import { describe, expect, it } from "vitest";

import { signInWithRetry } from "./sign-in";

type Reply = {
  data: { user: { id: string } | null };
  error: { name?: string; status?: number; code?: string } | null;
};

function fakeAuth(replies: Reply[]) {
  let calls = 0;
  const auth = async () => replies[Math.min(calls++, replies.length - 1)]!;
  return { auth, calls: () => calls };
}

const ok: Reply = { data: { user: { id: "u1" } }, error: null };
const wrongPassword: Reply = {
  data: { user: null },
  error: { name: "AuthApiError", status: 400 },
};
const networkDown: Reply = {
  data: { user: null },
  error: { name: "AuthRetryableFetchError", status: 0 },
};
const gateway: Reply = { data: { user: null }, error: { name: "AuthApiError", status: 503 } };

const rateLimited: Reply = {
  data: { user: null },
  error: { name: "AuthApiError", status: 429 },
};
const fast = { attempts: 3, baseDelayMs: 0, sleep: async () => undefined };

describe("signInWithRetry", () => {
  it("muvaffaqiyatli kirish — bitta so'rov", async () => {
    const f = fakeAuth([ok]);
    expect(await signInWithRetry(f.auth, fast)).toEqual({ kind: "ok", user: { id: "u1" } });
    expect(f.calls()).toBe(1);
  });

  it("noto'g'ri parol — qayta urinilmaydi, 'invalid'", async () => {
    const f = fakeAuth([wrongPassword]);
    expect(await signInWithRetry(f.auth, fast)).toEqual({ kind: "invalid" });
    expect(f.calls()).toBe(1);
  });

  it("tarmoq bir lahza uzilsa — qayta urinib kiradi", async () => {
    const f = fakeAuth([networkDown, gateway, ok]);
    expect(await signInWithRetry(f.auth, fast)).toEqual({ kind: "ok", user: { id: "u1" } });
    expect(f.calls()).toBe(3);
  });

  it("tarmoq uzilib qolsa — 'unavailable' (xato parol emas)", async () => {
    const f = fakeAuth([networkDown]);
    expect(await signInWithRetry(f.auth, fast)).toEqual({ kind: "unavailable", attempts: 3 });
    expect(f.calls()).toBe(3);
  });

  it("qayta urinishdan keyin aniq 'noto'g'ri parol' kelsa — 'invalid'", async () => {
    const f = fakeAuth([networkDown, wrongPassword]);
    expect(await signInWithRetry(f.auth, fast)).toEqual({ kind: "invalid" });
    expect(f.calls()).toBe(2);
  });

  it("xatosiz, lekin foydalanuvchisiz javob — 'invalid'", async () => {
    const f = fakeAuth([{ data: { user: null }, error: null }]);
    expect(await signInWithRetry(f.auth, fast)).toEqual({ kind: "invalid" });
  });

  it("Supabase limiti oshsa (429) — qayta urinadi; o'tsa kiradi", async () => {
    const f = fakeAuth([rateLimited, ok]);
    expect(await signInWithRetry(f.auth, fast)).toEqual({ kind: "ok", user: { id: "u1" } });
    expect(f.calls()).toBe(2);
  });

  it("limit tushmasa — 'busy' (noto'g'ri parol EMAS, hisob bloklanmaydi)", async () => {
    const f = fakeAuth([rateLimited]);
    expect(await signInWithRetry(f.auth, fast)).toEqual({ kind: "busy", attempts: 3 });
    expect(f.calls()).toBe(3);
  });
});
