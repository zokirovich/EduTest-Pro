import { describe, expect, it } from "vitest";

import { t } from "./i18n";
import { formatDateTime, formatDuration } from "./time";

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
