import { describe, expect, it } from "vitest";

import { t } from "./i18n";
import { formatDateTime, formatDuration, isoToTashkentInput, tashkentInputToIso } from "./time";

describe("time", () => {
  it("UTC vaqtni Toshkent (UTC+5) bo'yicha ko'rsatadi", () => {
    const out = formatDateTime("2026-12-04T06:29:00Z");
    expect(out).toContain("11:29");
    expect(out).toContain("2026");
  });

  it("noto'g'ri sanani rad etadi", () => {
    expect(() => formatDateTime("bu-sana-emas")).toThrow(RangeError);
  });

  it("davomiylik formati", () => {
    expect(formatDuration(65_000)).toBe("01:05");
    expect(formatDuration(3_725_000)).toBe("1:02:05");
    expect(formatDuration(-5)).toBe("00:00");
  });
});

describe("i18n", () => {
  it("kalit bo'yicha o'zbekcha matn", () => {
    expect(t("errors.FORBIDDEN")).toBe("Bu amal uchun ruxsatingiz yo'q.");
  });
});

describe("currentAcademicYear", () => {
  it("sentyabrdan yangi o'quv yili (Toshkent vaqti bo'yicha)", async () => {
    const { currentAcademicYear } = await import("./time");
    expect(currentAcademicYear(new Date("2026-12-06T10:00:00Z"))).toBe("2026-2027");
    expect(currentAcademicYear(new Date("2027-05-20T10:00:00Z"))).toBe("2026-2027");
    expect(currentAcademicYear(new Date("2027-09-01T10:00:00Z"))).toBe("2027-2028");
    // 31-avgust 20:00 UTC = 1-sentyabr 01:00 Toshkent → yangi yil
    expect(currentAcademicYear(new Date("2027-08-31T20:00:00Z"))).toBe("2027-2028");
    expect(currentAcademicYear(new Date("2027-08-31T18:00:00Z"))).toBe("2026-2027");
  });
});

describe("datetime-local (Toshkent)", () => {
  it("Toshkent mahalliy vaqti UTC'ga o'tkaziladi (UTC+5)", () => {
    expect(tashkentInputToIso("2026-12-10T09:00")).toBe("2026-12-10T04:00:00.000Z");
    expect(tashkentInputToIso("2027-01-01T03:30")).toBe("2026-12-31T22:30:00.000Z");
  });
  it("UTC → input qiymati (orqaga o'tkazish)", () => {
    expect(isoToTashkentInput("2026-12-10T04:00:00Z")).toBe("2026-12-10T09:00");
    expect(isoToTashkentInput("2026-12-31T22:30:00Z")).toBe("2027-01-01T03:30");
  });
  it("noto'g'ri yoki mavjud bo'lmagan sana — null", () => {
    expect(tashkentInputToIso("")).toBeNull();
    expect(tashkentInputToIso("2026-02-30T10:00")).toBeNull();
    expect(tashkentInputToIso("2026-12-10 09:00")).toBeNull();
    expect(tashkentInputToIso("bugun")).toBeNull();
  });
});
