import { describe, expect, it } from "vitest";

import { repetitionEstimate } from "./estimate";

describe("repetitionEstimate", () => {
  it("100 savol / 25 ta / 30 o'quvchi: takrorlanish muqarrar, o'rta daraja", () => {
    const e = repetitionEstimate({ students: 30, perStudent: 25, bankSize: 100 })!;
    expect(e.picks).toBe(750);
    expect(e.avgUses).toBe(7.5);
    expect(e.overlap).toBeCloseTo(6.25);
    expect(e.overlapPercent).toBeCloseTo(25);
    expect(e.level).toBe("medium");
  });

  it("o'quvchilar × N ≤ bank — takrorlanish yo'q", () => {
    const e = repetitionEstimate({ students: 4, perStudent: 25, bankSize: 100 })!;
    expect(e.level).toBe("none");
    expect(e.overlap).toBe(0);
  });

  it("chegarada (aynan teng) — takrorlanish yo'q", () => {
    expect(repetitionEstimate({ students: 4, perStudent: 25, bankSize: 100 })!.picks).toBe(100);
    expect(repetitionEstimate({ students: 5, perStudent: 20, bankSize: 100 })!.level).toBe("none");
  });

  it("bank = N bo'lsa hamma bir xil savollarni oladi — yuqori daraja (100%)", () => {
    const e = repetitionEstimate({ students: 30, perStudent: 25, bankSize: 25 })!;
    expect(e.overlapPercent).toBe(100);
    expect(e.level).toBe("high");
  });

  it("katta bank — past daraja", () => {
    const e = repetitionEstimate({ students: 30, perStudent: 10, bankSize: 200 })!;
    expect(e.overlapPercent).toBeCloseTo(5);
    expect(e.level).toBe("low");
  });

  it("bitta o'quvchi — takrorlanish yo'q", () => {
    expect(repetitionEstimate({ students: 1, perStudent: 25, bankSize: 25 })!.level).toBe("none");
  });

  it("noto'g'ri kirish (0, NaN, N > bank) — null", () => {
    expect(repetitionEstimate({ students: 0, perStudent: 25, bankSize: 100 })).toBeNull();
    expect(repetitionEstimate({ students: 30, perStudent: Number.NaN, bankSize: 100 })).toBeNull();
    expect(repetitionEstimate({ students: 30, perStudent: 120, bankSize: 100 })).toBeNull();
  });
});
