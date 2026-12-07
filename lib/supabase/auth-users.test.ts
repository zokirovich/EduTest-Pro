import { describe, expect, it } from "vitest";

import {
  createAuthUser,
  createAuthUsersAll,
  deleteAuthUser,
  type AuthAdminLike,
  type CreateUserAttributes,
  type NewAuthUser,
} from "./auth-users";

/**
 * GoTrue admin API'ning soxta nusxasi: foydalanuvchilar xotirada, email noyob.
 * Nosozliklar: "drop" — so'rov serverga yetmadi; "lost" — server BAJARDI, lekin javob yo'qoldi;
 * "e500" — server xatosi (auth-js uni ham AuthRetryableFetchError qiladi).
 */
type Mode = "ok" | "drop" | "lost" | "e500";
type Op = "createUser" | "getUserById" | "deleteUser";

const netErr = () => ({ name: "AuthRetryableFetchError", status: 0, message: "fetch failed" });
const notFound = () => ({
  name: "AuthApiError",
  status: 404,
  code: "user_not_found",
  message: "User not found",
});

class FakeAuth implements AuthAdminLike {
  users = new Map<string, string>(); // id → email
  calls: Record<Op, number> = { createUser: 0, getUserById: 0, deleteUser: 0 };
  plan: Record<Op, Mode[]> = { createUser: [], getUserById: [], deleteUser: [] };
  constructor(private readonly random?: (op: Op) => Mode) {}

  private mode(op: Op): Mode {
    this.calls[op]++;
    return this.plan[op].shift() ?? this.random?.(op) ?? "ok";
  }

  async createUser(a: CreateUserAttributes) {
    const mode = this.mode("createUser");
    if (mode === "drop") return { data: { user: null }, error: netErr() };
    if (mode === "e500")
      return { data: { user: null }, error: { name: "AuthRetryableFetchError", status: 500 } };
    const email = a.email.toLowerCase();
    if ([...this.users.values()].includes(email)) {
      if (mode === "lost") return { data: { user: null }, error: netErr() };
      return {
        data: { user: null },
        error: {
          name: "AuthApiError",
          status: 422,
          code: "email_exists",
          message: "already registered",
        },
      };
    }
    this.users.set(a.id, email);
    if (mode === "lost") return { data: { user: null }, error: netErr() };
    return { data: { user: { id: a.id, email } }, error: null };
  }

  async getUserById(id: string) {
    const mode = this.mode("getUserById");
    if (mode === "drop" || mode === "lost") return { data: { user: null }, error: netErr() };
    const email = this.users.get(id);
    return email
      ? { data: { user: { id, email } }, error: null }
      : { data: { user: null }, error: notFound() };
  }

  // auth-js 2.120: deleteUser avval getUserById qiladi (yo'q bo'lsa 404 qaytadi), keyin DELETE
  async deleteUser(id: string) {
    const mode = this.mode("deleteUser");
    if (mode === "drop") return { data: { user: null }, error: netErr() };
    if (!this.users.has(id)) return { data: { user: null }, error: notFound() };
    if (mode === "e500")
      return { data: { user: null }, error: { name: "AuthRetryableFetchError", status: 500 } };
    this.users.delete(id);
    if (mode === "lost") return { data: { user: null }, error: netErr() };
    return { data: { user: null }, error: null };
  }
}

const noSleep = { sleep: async () => undefined };
let seq = 0;
const newUser = (login: string): NewAuthUser => ({
  id: `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`,
  email: `${login}@maktab.edutest.local`,
  password: "Parol12345",
});

describe("createAuthUser", () => {
  it("oddiy holat: oldindan berilgan ID bilan bitta so'rovda yaratiladi", async () => {
    const auth = new FakeAuth();
    const u = newUser("ali");
    expect(await createAuthUser(auth, u, noSleep)).toEqual({ status: "created", userId: u.id });
    expect(auth.calls.createUser).toBe(1);
  });

  it("javob yo'qoldi (server yaratgan) → qayta urinish 'email band' oladi → ID bo'yicha tekshiriladi → bizniki", async () => {
    const auth = new FakeAuth();
    auth.plan.createUser = ["lost"];
    const u = newUser("vali");
    expect(await createAuthUser(auth, u, noSleep)).toEqual({ status: "created", userId: u.id });
    expect(auth.users.size).toBe(1); // ikkinchi hisob yaratilmagan
  });

  it("so'rov serverga yetmadi → qayta yuboriladi va yaratiladi", async () => {
    const auth = new FakeAuth();
    auth.plan.createUser = ["drop", "drop"];
    const u = newUser("gani");
    expect(await createAuthUser(auth, u, noSleep)).toEqual({ status: "created", userId: u.id });
    expect(auth.calls.createUser).toBe(3);
  });

  it("server 500 (auth-js 'retryable' deb belgilaydi) → qayta urinib yaratiladi", async () => {
    const auth = new FakeAuth();
    auth.plan.createUser = ["e500"];
    const u = newUser("olim");
    expect((await createAuthUser(auth, u, noSleep)).status).toBe("created");
  });

  it("email haqiqatan boshqa foydalanuvchida → 'exists' (begona hisobga tegilmaydi)", async () => {
    const auth = new FakeAuth();
    auth.users.set("11111111-1111-4111-8111-111111111111", "band@maktab.edutest.local");
    expect(await createAuthUser(auth, newUser("band"), noSleep)).toEqual({ status: "exists" });
    expect(auth.users.size).toBe(1);
  });

  it("noma'lum urinishdan keyin ham email begona bo'lsa → 'exists'", async () => {
    const auth = new FakeAuth();
    auth.users.set("11111111-1111-4111-8111-111111111111", "band@maktab.edutest.local");
    auth.plan.createUser = ["drop"];
    expect(await createAuthUser(auth, newUser("band"), noSleep)).toEqual({ status: "exists" });
  });

  it("server xatosiz, lekin foydalanuvchisiz javob qaytarsa → failed + maybeCreated (ID o'chirib qo'yiladi)", async () => {
    const auth: AuthAdminLike = {
      createUser: async () => ({ data: { user: null }, error: null }),
      getUserById: async () => ({ data: { user: null }, error: notFound() }),
      deleteUser: async () => ({ error: null }),
    };
    const res = await createAuthUser(auth, newUser("bosh"), noSleep);
    expect(res).toMatchObject({ status: "failed", maybeCreated: true });
  });

  it("tarmoq butunlay yo'q va tekshirib bo'lmaydi → failed + maybeCreated (kompensatsiya shu ID ni o'chiradi)", async () => {
    const auth = new FakeAuth(() => "drop");
    const res = await createAuthUser(auth, newUser("x"), noSleep);
    expect(res).toMatchObject({ status: "failed", maybeCreated: true });
  });

  it("tarmoq yo'q, lekin tekshiruv 'topilmadi' dedi → failed, maybeCreated=false", async () => {
    const auth = new FakeAuth();
    auth.plan.createUser = ["drop", "drop", "drop", "drop"];
    const res = await createAuthUser(auth, newUser("y"), noSleep);
    expect(res).toMatchObject({ status: "failed", maybeCreated: false, detail: "fetch failed" });
  });
});

describe("deleteAuthUser", () => {
  it("javob yo'qolgan o'chirish qayta urinilganda 404 — muvaffaqiyat", async () => {
    const auth = new FakeAuth();
    const u = newUser("d1");
    auth.users.set(u.id, u.email);
    auth.plan.deleteUser = ["lost"];
    expect(await deleteAuthUser(auth, u.id, noSleep)).toBe(true);
    expect(auth.users.size).toBe(0);
  });

  it("mavjud bo'lmagan foydalanuvchi — muvaffaqiyat (idempotent)", async () => {
    expect(await deleteAuthUser(new FakeAuth(), newUser("d2").id, noSleep)).toBe(true);
  });

  it("tarmoq tiklanmasa — false (yetim sifatida xabar qilinadi)", async () => {
    const auth = new FakeAuth(() => "drop");
    const u = newUser("d3");
    auth.users.set(u.id, u.email);
    expect(await deleteAuthUser(auth, u.id, noSleep)).toBe(false);
  });
});

describe("createAuthUsersAll", () => {
  it("hammasi yaratiladi, ID lar kirish tartibida", async () => {
    const auth = new FakeAuth();
    const users = Array.from({ length: 12 }, (_, i) => newUser(`u${i}`));
    const res = await createAuthUsersAll(auth, users, noSleep);
    expect(res).toEqual({ ok: true, userIds: users.map((u) => u.id) });
    expect(auth.users.size).toBe(12);
  });

  it("bittasi band → yaratilganlarning HAMMASI o'chiriladi, keyingilari boshlanmaydi", async () => {
    const auth = new FakeAuth();
    auth.users.set("11111111-1111-4111-8111-111111111111", "u2@maktab.edutest.local");
    const users = Array.from({ length: 6 }, (_, i) => newUser(`u${i}`));
    const res = await createAuthUsersAll(auth, users, { ...noSleep, concurrency: 1 });
    expect(res).toMatchObject({ ok: false, index: 2, exists: true, orphans: [] });
    expect([...auth.users.values()]).toEqual(["u2@maktab.edutest.local"]);
    expect(auth.calls.createUser).toBe(3); // u3..u5 boshlanmadi
  });

  it("kompensatsiyadagi uzilishlar qayta urinish bilan yengiladi — yetim qolmaydi", async () => {
    const auth = new FakeAuth();
    auth.users.set("11111111-1111-4111-8111-111111111111", "u3@maktab.edutest.local");
    auth.plan.deleteUser = ["lost", "drop", "e500"];
    const users = Array.from({ length: 4 }, (_, i) => newUser(`u${i}`));
    const res = await createAuthUsersAll(auth, users, { ...noSleep, concurrency: 1 });
    expect(res).toMatchObject({ ok: false, exists: true, orphans: [] });
    expect(auth.users.size).toBe(1);
  });

  it("o'chirib bo'lmagan hisoblar 'orphans' ro'yxatida qaytadi (yashirilmaydi)", async () => {
    const auth = new FakeAuth();
    auth.users.set("11111111-1111-4111-8111-111111111111", "u1@maktab.edutest.local");
    auth.plan.deleteUser = ["drop", "drop", "drop", "drop"];
    const users = [newUser("u0"), newUser("u1")];
    const res = await createAuthUsersAll(auth, users, { ...noSleep, concurrency: 1 });
    expect(res).toMatchObject({ ok: false, orphans: [users[0]!.id] });
  });

  it("xossa: tasodifiy uzilishlarda (300 marta) holat izchil — yo hammasi, yo hech biri (+ xabar qilingan yetimlar)", async () => {
    let s = 12345;
    const rnd = () => (s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    for (let trial = 0; trial < 300; trial++) {
      const failP = [0.05, 0.2, 0.4][trial % 3]!;
      const auth = new FakeAuth(() => {
        const r = rnd();
        return r < failP / 2 ? "drop" : r < failP ? "lost" : "ok";
      });
      const taken = trial % 4 === 0; // ba'zi sinovlarda bitta email haqiqatan band
      if (taken) auth.users.set("11111111-1111-4111-8111-111111111111", "t5@maktab.edutest.local");
      const users = Array.from({ length: 10 }, (_, i) => newUser(`t${i}`));
      const res = await createAuthUsersAll(auth, users, { ...noSleep, concurrency: 3 });
      const ours = users.filter((u) => auth.users.has(u.id)).map((u) => u.id);
      if (res.ok) {
        expect(taken).toBe(false);
        expect(res.userIds).toEqual(users.map((u) => u.id));
        expect(ours).toHaveLength(10);
      } else {
        // Muvaffaqiyatsiz: bazada faqat xabar qilingan yetimlar qolishi mumkin
        expect(ours.every((id) => res.orphans.includes(id))).toBe(true);
      }
      // Hech qachon ikki nusxa yo'q: har email bitta
      const emails = [...auth.users.values()];
      expect(new Set(emails).size).toBe(emails.length);
    }
  });
});
