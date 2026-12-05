import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import type { SessionUser } from "@/lib/auth/types";

import { createDefineAction, type ActionDeps, type AuditEntry } from "./create-define-action";
import { ActionError } from "./errors";

const teacher: SessionUser = {
  id: "11111111-1111-1111-1111-111111111111",
  email: "t@test.uz",
  organizationId: "33333333-3333-3333-3333-333333333333",
  login: "teacher.1",
  role: "teacher",
  fullName: "O'qituvchi",
  mustChangePassword: false,
};
const student: SessionUser = {
  ...teacher,
  id: "22222222-2222-2222-2222-222222222222",
  login: "student.1",
  role: "student",
};

function setup(user: SessionUser | null, opts: { rateAllowed?: boolean } = {}) {
  const audits: AuditEntry[] = [];
  const calls: string[] = [];
  const deps: ActionDeps = {
    getSession: vi.fn(async () => {
      calls.push("session");
      return user;
    }),
    getRequestMeta: async () => ({ ip: "10.0.0.1", userAgent: "vitest", requestId: "req-1" }),
    writeAudit: vi.fn(async (entry: AuditEntry) => {
      calls.push(`audit:${entry.status}`);
      audits.push(entry);
    }),
    checkRateLimit: vi.fn(async () => {
      calls.push("ratelimit");
      return opts.rateAllowed ?? true;
    }),
    logError: vi.fn(),
  };
  return { defineAction: createDefineAction(deps), deps, audits, calls };
}

const schema = z.object({ name: z.string().trim().min(2, { error: "Kamida 2 belgi" }) });

describe("defineAction", () => {
  it("sessiyasiz UNAUTHENTICATED, handler chaqirilmaydi", async () => {
    const { defineAction } = setup(null);
    const handler = vi.fn();
    const action = defineAction({
      name: "x.create",
      roles: ["teacher"],
      input: schema,
      audit: false,
      handler,
    });
    const res = await action({ name: "Abc" });
    expect(res).toMatchObject({ ok: false, error: { code: "UNAUTHENTICATED" } });
    expect(handler).not.toHaveBeenCalled();
  });

  it("noto'g'ri rol FORBIDDEN va 'denied' audit", async () => {
    const { defineAction, audits } = setup(student);
    const handler = vi.fn();
    const action = defineAction({
      name: "x.create",
      roles: ["teacher", "admin"],
      input: schema,
      audit: false,
      handler,
    });
    const res = await action({ name: "Abc" });
    expect(res).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect(handler).not.toHaveBeenCalled();
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      status: "denied",
      actorId: student.id,
      organizationId: student.organizationId,
      action: "x.create",
    });
  });

  it("Zod xatosi maydon bo'yicha qaytadi, handler chaqirilmaydi", async () => {
    const { defineAction } = setup(teacher);
    const handler = vi.fn();
    const action = defineAction({
      name: "x.create",
      roles: ["teacher"],
      input: schema,
      audit: false,
      handler,
    });
    const res = await action({ name: " a " });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("VALIDATION");
      expect(res.error.fieldErrors?.name).toEqual(["Kamida 2 belgi"]);
    }
    expect(handler).not.toHaveBeenCalled();
  });

  it("muvaffaqiyat: tartib sessiya → ratelimit → handler → audit, Zod natijasi (trim) beriladi", async () => {
    const { defineAction, audits, calls } = setup(teacher);
    const action = defineAction({
      name: "class.create",
      roles: ["teacher"],
      input: schema,
      rateLimit: { limit: 5, windowMs: 60_000 },
      // handler audit'dan OLDIN yoziladi: shunda `out` tipi handler natijasidan aniqlanadi.
      handler: async ({ input, user }) => {
        calls.push("handler");
        return { id: "c-1", name: input.name, owner: user.id };
      },
      audit: {
        entityType: "class",
        entityId: (_input, out) => out.id,
        metadata: (input) => ({ name: input.name }),
      },
    });
    const res = await action({ name: "  9-A  " });
    expect(res).toEqual({ ok: true, data: { id: "c-1", name: "9-A", owner: teacher.id } });
    expect(calls).toEqual(["session", "ratelimit", "handler", "audit:success"]);
    expect(audits[0]).toMatchObject({
      action: "class.create",
      status: "success",
      actorRole: "teacher",
      entityType: "class",
      entityId: "c-1",
      metadata: { name: "9-A" },
    });
  });

  it("rate limit oshsa RATE_LIMITED", async () => {
    const { defineAction } = setup(teacher, { rateAllowed: false });
    const handler = vi.fn();
    const action = defineAction({
      name: "x.create",
      roles: ["teacher"],
      input: schema,
      rateLimit: { limit: 1, windowMs: 1000 },
      audit: false,
      handler,
    });
    const res = await action({ name: "Abc" });
    expect(res).toMatchObject({ ok: false, error: { code: "RATE_LIMITED" } });
    expect(handler).not.toHaveBeenCalled();
  });

  it("ActionError foydalanuvchi xabari bilan qaytadi", async () => {
    const { defineAction } = setup(teacher);
    const action = defineAction({
      name: "exam.start",
      roles: ["teacher"],
      input: schema,
      audit: false,
      handler: async () => {
        throw new ActionError("BUSINESS_RULE", "Imtihon allaqachon boshlangan");
      },
    });
    expect(await action({ name: "Abc" })).toEqual({
      ok: false,
      error: { code: "BUSINESS_RULE", message: "Imtihon allaqachon boshlangan" },
    });
  });

  it("kutilmagan xato tafsiloti mijozga chiqmaydi, 'error' audit yoziladi", async () => {
    const { defineAction, audits, deps } = setup(teacher);
    const action = defineAction({
      name: "x.create",
      roles: ["teacher"],
      input: schema,
      audit: { entityType: "x" },
      handler: async () => {
        throw new Error("DB parol: secret123");
      },
    });
    const res = await action({ name: "Abc" });
    expect(res).toMatchObject({ ok: false, error: { code: "INTERNAL" } });
    expect(JSON.stringify(res)).not.toContain("secret123");
    expect(audits[0]).toMatchObject({ status: "error" });
    expect(deps.logError).toHaveBeenCalled();
  });

  it("audit yozilmasa ham muvaffaqiyatli mutatsiya natijasi qaytadi va xato loglanadi", async () => {
    const { defineAction, deps } = setup(teacher);
    (deps.writeAudit as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("db down"));
    const action = defineAction({
      name: "x.create",
      roles: ["teacher"],
      input: schema,
      audit: { entityType: "x" },
      handler: async () => "ok",
    });
    expect(await action({ name: "Abc" })).toEqual({ ok: true, data: "ok" });
    expect(deps.logError).toHaveBeenCalledWith("audit log yozilmadi", expect.any(Object));
  });

  it("public amal sessiyasiz ishlaydi va IP bo'yicha rate limit kaliti ishlatadi", async () => {
    const { defineAction, deps } = setup(null);
    const action = defineAction({
      name: "auth.login",
      auth: "public",
      roles: undefined,
      input: schema,
      rateLimit: { limit: 5, windowMs: 60_000 },
      audit: false,
      handler: async ({ user }) => (user === null ? "anon" : "user"),
    });
    expect(await action({ name: "Abc" })).toEqual({ ok: true, data: "anon" });
    expect(deps.checkRateLimit).toHaveBeenCalledWith("auth.login:ip:10.0.0.1", {
      limit: 5,
      windowMs: 60_000,
    });
  });

  it("auth required + bo'sh roles — konfiguratsiya xatosi", () => {
    const { defineAction } = setup(teacher);
    expect(() =>
      defineAction({ name: "bad", roles: [], input: schema, audit: false, handler: async () => 1 }),
    ).toThrow(/roles/);
  });

  it("Next redirect xatosini yutib yubormaydi", async () => {
    const { defineAction } = setup(teacher);
    const redirectErr = Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/login;307;",
    });
    const action = defineAction({
      name: "x",
      roles: ["teacher"],
      input: schema,
      audit: false,
      handler: async () => {
        throw redirectErr;
      },
    });
    await expect(action({ name: "Abc" })).rejects.toBe(redirectErr);
  });
});
