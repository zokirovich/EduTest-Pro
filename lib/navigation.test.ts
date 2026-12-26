import { describe, expect, it } from "vitest";

import { isActive, navFor } from "./navigation";
import { parseTheme } from "./theme";

describe("navFor", () => {
  const hrefs = (role: Parameters<typeof navFor>[0]) => navFor(role).map((i) => i.href);

  it("o'qituvchi: 8 bo'lim, Auditlar bor, Boshqaruv yo'q", () => {
    expect(hrefs("teacher")).toEqual([
      "/teacher",
      "/teacher/classes",
      "/teacher/students",
      "/teacher/banks",
      "/teacher/exams",
      "/teacher/results",
      "/teacher/audit",
      "/teacher/settings",
    ]);
  });

  it("admin va owner: Auditlar va Boshqaruv ham bor", () => {
    for (const role of ["admin", "owner"] as const) {
      expect(hrefs(role)).toContain("/teacher/audit");
      expect(hrefs(role)).toContain("/admin");
    }
  });

  it("o'quvchi: faqat o'z bo'limlari", () => {
    expect(hrefs("student")).toEqual(["/student", "/student/profile"]);
  });
});

describe("isActive", () => {
  it("Dashboard faqat aniq mos kelganda faol", () => {
    expect(isActive("/teacher", { href: "/teacher", exact: true })).toBe(true);
    expect(isActive("/teacher/classes", { href: "/teacher", exact: true })).toBe(false);
  });
  it("ichki sahifalarda bo'lim faol", () => {
    expect(isActive("/teacher/exams/123", { href: "/teacher/exams" })).toBe(true);
    expect(isActive("/teacher/examsX", { href: "/teacher/exams" })).toBe(false);
  });
});

describe("parseTheme", () => {
  it("noma'lum qiymat — tizim bo'yicha", () => {
    expect(parseTheme("dark")).toBe("dark");
    expect(parseTheme("light")).toBe("light");
    expect(parseTheme("<script>")).toBe("system");
    expect(parseTheme(undefined)).toBe("system");
  });
});
