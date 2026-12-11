import { describe, expect, it } from "vitest";

import {
  ipThrottleKey,
  isSyntheticEmail,
  loginFromEmail,
  parseIdentifier,
  slugify,
  syntheticEmail,
} from "./identifier";
import { newPasswordSchema, passwordContainsIdentity } from "./password";
import {
  CHANGE_PASSWORD_PATH,
  postLoginRedirect,
  resolveRouteAccess,
  safeNextPath,
  type RouteSession,
} from "./routes";

describe("parseIdentifier", () => {
  it("email'ni kichik harfga keltiradi", () => {
    expect(parseIdentifier("  Teacher@Mail.UZ ")).toEqual({
      kind: "email",
      email: "teacher@mail.uz",
      throttleKey: "id:teacher@mail.uz",
    });
  });

  it("login uchun tashkilot kodi majburiy", () => {
    expect(parseIdentifier("student01")).toEqual({ error: "ORG_REQUIRED" });
    expect(parseIdentifier("student01", "  ")).toEqual({ error: "ORG_REQUIRED" });
  });

  it("login + tashkilot kodi normallashtiriladi", () => {
    expect(parseIdentifier(" Student01 ", " Demo-Maktab ")).toEqual({
      kind: "login",
      login: "student01",
      orgSlug: "demo-maktab",
      throttleKey: "id:student01@demo-maktab",
    });
  });

  it("noto'g'ri login, kod va email rad etiladi", () => {
    expect(parseIdentifier("a", "demo-maktab")).toEqual({ error: "INVALID_LOGIN" });
    expect(parseIdentifier("ali vali", "demo-maktab")).toEqual({ error: "INVALID_LOGIN" });
    expect(parseIdentifier("student01", "demo maktab")).toEqual({ error: "INVALID_ORG" });
    expect(parseIdentifier("x@y")).toEqual({ error: "INVALID_EMAIL" });
  });

  it("SQL/maxsus belgilar login sifatida o'tmaydi", () => {
    expect(parseIdentifier("admin'--", "demo-maktab")).toEqual({ error: "INVALID_LOGIN" });
  });
});

describe("ichki email va kalitlar", () => {
  it("o'quvchi uchun ichki email", () => {
    expect(syntheticEmail("Student01", "Demo-Maktab")).toBe("student01@demo-maktab.edutest.local");
    expect(isSyntheticEmail("student01@demo-maktab.edutest.local")).toBe(true);
    expect(isSyntheticEmail("teacher@mail.uz")).toBe(false);
  });

  it("IP kaliti", () => {
    expect(ipThrottleKey("1.2.3.4")).toBe("ip:1.2.3.4");
    expect(ipThrottleKey(null)).toBe("ip:unknown");
  });

  it("slugify o'zbekcha nomlar bilan", () => {
    expect(slugify("Toshkent 5-maktab")).toBe("toshkent-5-maktab");
    expect(slugify("G'alaba o'quv markazi")).toBe("galaba-oquv-markazi");
    expect(slugify("Ўқув маркази")).toBe("oquv-markazi");
    expect(slugify("!!")).toBe("");
  });

  it("email'dan login taklifi", () => {
    expect(loginFromEmail("Ali.Valiyev+1@mail.uz")).toBe("ali.valiyev1");
    expect(loginFromEmail("._@x.uz")).toBe("");
  });
});

describe("parol qoidasi", () => {
  it("talablarga javob beradigan parol", () => {
    expect(newPasswordSchema.safeParse("Maktab2026").success).toBe(true);
  });

  it("qisqa, raqamsiz, harfsiz, bo'sh joyli parollar rad etiladi", () => {
    for (const bad of ["Ab1", "faqatharf", "12345678", "bor 12345"]) {
      expect(newPasswordSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("72 belgidan uzun parol rad etiladi", () => {
    expect(newPasswordSchema.safeParse("a1".repeat(37)).success).toBe(false);
  });

  it("login parol ichida bo'lsa aniqlanadi", () => {
    expect(passwordContainsIdentity("student01abc", "student01")).toBe(true);
    expect(passwordContainsIdentity("Maktab2026", "student01", null)).toBe(false);
  });
});

describe("marshrut himoyasi", () => {
  const student: RouteSession = { role: "student", mustChangePassword: false };
  const teacher: RouteSession = { role: "teacher", mustChangePassword: false };
  const owner: RouteSession = { role: "owner", mustChangePassword: false };
  const fresh: RouteSession = { role: "student", mustChangePassword: true };

  it("sessiyasiz himoyalangan sahifa → /login?next=", () => {
    expect(resolveRouteAccess("/teacher/classes", null)).toEqual({
      type: "redirect",
      to: "/login?next=%2Fteacher%2Fclasses",
    });
    expect(resolveRouteAccess(CHANGE_PASSWORD_PATH, null)).toEqual({
      type: "redirect",
      to: "/login",
    });
  });

  it("o'quvchi /teacher ga kira olmaydi va aksincha", () => {
    expect(resolveRouteAccess("/teacher", student)).toEqual({ type: "redirect", to: "/student" });
    expect(resolveRouteAccess("/student", teacher)).toEqual({ type: "redirect", to: "/teacher" });
    expect(resolveRouteAccess("/admin", teacher)).toEqual({ type: "redirect", to: "/teacher" });
  });

  it("owner admin va teacher hududlariga kira oladi, student hududiga emas", () => {
    expect(resolveRouteAccess("/admin", owner)).toEqual({ type: "allow" });
    expect(resolveRouteAccess("/teacher", owner)).toEqual({ type: "allow" });
    expect(resolveRouteAccess("/student", owner)).toEqual({ type: "redirect", to: "/teacher" });
  });

  it("imtihon oynasi (/exam) faqat o'quvchiga, parol almashtirilgandan keyin", () => {
    expect(resolveRouteAccess("/exam/abc", student)).toEqual({ type: "allow" });
    expect(resolveRouteAccess("/exam/abc", teacher)).toEqual({ type: "redirect", to: "/teacher" });
    expect(resolveRouteAccess("/exam/abc", null)).toEqual({
      type: "redirect",
      to: "/login?next=%2Fexam%2Fabc",
    });
    expect(resolveRouteAccess("/exam/abc", fresh)).toEqual({
      type: "redirect",
      to: CHANGE_PASSWORD_PATH,
    });
  });

  it("prefiksga o'xshash yo'l himoyalangan deb hisoblanmaydi", () => {
    expect(resolveRouteAccess("/teachers-info", null)).toEqual({ type: "allow" });
  });

  it("parolni almashtirish majburiy bo'lsa hamma joydan /change-password ga", () => {
    expect(resolveRouteAccess("/student", fresh)).toEqual({
      type: "redirect",
      to: CHANGE_PASSWORD_PATH,
    });
    expect(resolveRouteAccess("/login", fresh)).toEqual({
      type: "redirect",
      to: CHANGE_PASSWORD_PATH,
    });
    expect(resolveRouteAccess(CHANGE_PASSWORD_PATH, fresh)).toEqual({ type: "allow" });
  });

  it("kirgan foydalanuvchi /login ga kirsa o'z sahifasiga", () => {
    expect(resolveRouteAccess("/login", teacher)).toEqual({ type: "redirect", to: "/teacher" });
  });

  it("ochiq sahifalar hammaga", () => {
    expect(resolveRouteAccess("/", null)).toEqual({ type: "allow" });
    expect(resolveRouteAccess("/login", null)).toEqual({ type: "allow" });
  });
});

describe("redirect xavfsizligi", () => {
  it("tashqi va xavfli manzillar rad etiladi", () => {
    for (const bad of [
      "https://evil.uz",
      "//evil.uz",
      "/\\evil.uz",
      "javascript:alert(1)",
      "teacher",
      "/a\nb",
    ]) {
      expect(safeNextPath(bad)).toBeNull();
    }
    expect(safeNextPath("/teacher/classes?x=1")).toBe("/teacher/classes?x=1");
  });

  it("kirishdan keyin: next faqat rolga ruxsat bo'lsa", () => {
    const teacher = { role: "teacher" as const, mustChangePassword: false };
    expect(postLoginRedirect(teacher, "/teacher/classes")).toBe("/teacher/classes");
    expect(postLoginRedirect(teacher, "/admin")).toBe("/teacher");
    expect(postLoginRedirect(teacher, "https://evil.uz")).toBe("/teacher");
    expect(postLoginRedirect(teacher, "/login")).toBe("/teacher");
    expect(postLoginRedirect({ role: "student", mustChangePassword: true }, "/student")).toBe(
      CHANGE_PASSWORD_PATH,
    );
  });
});
