import { describe, expect, it } from "vitest";

import { matchClass, rowsFromTable, validateImportRows, type ImportClass } from "./import-rules";

const classes: ImportClass[] = [
  { id: "c7a", name: "7-A", academicYear: "2026-2027" },
  { id: "c7b", name: "7-B", academicYear: "2026-2027" },
  { id: "c8a-old", name: "8-A", academicYear: "2025-2026" },
  { id: "c8a", name: "8-A", academicYear: "2026-2027" },
];

const header = ["Familiya", "Ism", "Login", "Sinf"];

function rows(...data: string[][]) {
  const r = rowsFromTable([header, ...data]);
  if (!r.ok) throw new Error(r.error);
  return r.rows;
}

describe("rowsFromTable", () => {
  it("ustunlar nomi bo'yicha topiladi (tartib ixtiyoriy, katta-kichik harf, ruscha)", () => {
    const r = rowsFromTable([
      ["  ", ""],
      ["СИНФ", "логин", "имя", "фамилия"].map((h, i) => (i === 0 ? "Sinf" : h)),
      ["7-A", "ali.v", "Ali", "Valiyev"],
    ]);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.rows).toEqual([
        { rowNo: 3, lastName: "Valiyev", firstName: "Ali", login: "ali.v", className: "7-A" },
      ]);
    }
  });

  it("ustun yetishmasa — tushunarli xato", () => {
    const r = rowsFromTable([
      ["Familiya", "Ism", "Sinf"],
      ["A", "B", "7-A"],
    ]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("Login");
  });

  it("bo'sh qatorlar tashlanadi, qator raqami Excel'dagidek", () => {
    const r = rows(["A", "B", "a.b", "7-A"], ["", "", "", ""], ["C", "D", "c.d", "7-A"]);
    expect(r.map((x) => x.rowNo)).toEqual([2, 4]);
  });

  it("500 tadan ko'p qator rad etiladi", () => {
    const many = Array.from({ length: 501 }, (_, i) => ["A", "B", `u${i}.x`, "7-A"]);
    const r = rowsFromTable([header, ...many]);
    expect(r.ok).toBe(false);
  });

  it("bo'sh fayl", () => {
    expect(rowsFromTable([]).ok).toBe(false);
    expect(rowsFromTable([header]).ok).toBe(false);
  });
});

describe("matchClass", () => {
  it("'7-A', '7 a', '7a' — bir xil sinf", () => {
    for (const cell of ["7-A", "7 a", "7a", " 7-a "]) {
      const m = matchClass(cell, classes);
      expect(m.ok && m.cls.id).toBe("c7a");
    }
  });

  it("bir nechta o'quv yilida bo'lsa — noaniq; yil yozilsa — aniq", () => {
    expect(matchClass("8-A", classes)).toEqual({ ok: false, reason: "AMBIGUOUS" });
    const m = matchClass("8-A 2025-2026", classes);
    expect(m.ok && m.cls.id).toBe("c8a-old");
    const m2 = matchClass("8-A (2026-2027)", classes);
    expect(m2.ok && m2.cls.id).toBe("c8a");
  });

  it("topilmadi", () => {
    expect(matchClass("11-Z", classes)).toEqual({ ok: false, reason: "NOT_FOUND" });
  });
});

describe("validateImportRows", () => {
  it("to'g'ri qatorlar normallashtiriladi (login kichik harf, bo'sh joylar)", () => {
    const { valid, issues } = validateImportRows(
      rows(["  Karimova ", "Madina  Gul", " M.Karimova ", "7-a"]),
      {
        classes,
        takenLogins: new Set(),
      },
    );
    expect(issues).toEqual([]);
    expect(valid).toEqual([
      {
        rowNo: 2,
        lastName: "Karimova",
        firstName: "Madina Gul",
        login: "m.karimova",
        classId: "c7a",
        className: "7-A",
      },
    ]);
  });

  it("bo'sh maydonlar — har biri alohida xato", () => {
    const { valid, issues } = validateImportRows(rows(["", "", "", "7-A"], ["A", "B", "a.b", ""]), {
      classes,
      takenLogins: new Set(),
    });
    expect(valid).toHaveLength(0);
    expect(issues.filter((i) => i.rowNo === 2).map((i) => i.field)).toEqual([
      "lastName",
      "firstName",
      "login",
    ]);
    expect(issues.filter((i) => i.rowNo === 3).map((i) => i.field)).toEqual(["className"]);
  });

  it("faylda takroriy login — ikkala qator ham xato (qatorlar ko'rsatiladi)", () => {
    const { valid, issues } = validateImportRows(
      rows(["A", "B", "ali.v", "7-A"], ["C", "D", "x.y", "7-A"], ["E", "F", "ALI.V", "7-B"]),
      { classes, takenLogins: new Set() },
    );
    expect(valid.map((v) => v.login)).toEqual(["x.y"]);
    const dup = issues.filter((i) => i.field === "login");
    expect(dup.map((i) => i.rowNo)).toEqual([2, 4]);
    expect(dup[0]!.message).toContain("takrorlangan");
    expect(dup[0]!.message).toContain("2, 4");
  });

  it("bazada band login", () => {
    const { valid, issues } = validateImportRows(rows(["A", "B", "student01", "7-A"]), {
      classes,
      takenLogins: new Set(["student01"]),
    });
    expect(valid).toHaveLength(0);
    expect(issues[0]!.message).toContain("band");
  });

  it("noto'g'ri sinf va ruxsat etilmagan (ro'yxatda yo'q) sinf", () => {
    const { issues } = validateImportRows(
      rows(["A", "B", "a.b", "11-Z"], ["C", "D", "c.d", "8-A"]),
      {
        classes,
        takenLogins: new Set(),
      },
    );
    expect(issues.map((i) => [i.rowNo, i.field])).toEqual([
      [2, "className"],
      [3, "className"],
    ]);
    expect(issues[0]!.message).toContain("topilmadi");
    expect(issues[1]!.message).toContain("o'quv yilini");
  });

  it("noto'g'ri login va ism formati (formula ham)", () => {
    const { issues } = validateImportRows(
      rows(["=HYPERLINK(1)", "Ali2", "ab", "7-A"], ["Ok", "Ok", "-bad", "7-A"]),
      {
        classes,
        takenLogins: new Set(),
      },
    );
    expect(issues.map((i) => [i.rowNo, i.field])).toEqual([
      [2, "lastName"],
      [2, "firstName"],
      [2, "login"],
      [3, "login"],
    ]);
  });

  it("apostrofli o'zbek ismlari to'g'ri", () => {
    const { valid } = validateImportRows(
      rows(["G'ulomova", "O‘g‘iloy", "o.g", "7-A"], ["To'xtayev", "Ma'ruf", "m.t", "7-A"]),
      {
        classes,
        takenLogins: new Set(),
      },
    );
    expect(valid).toHaveLength(2);
  });
});
