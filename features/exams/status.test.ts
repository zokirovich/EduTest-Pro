import { describe, expect, it } from "vitest";

import { effectiveExamStatus } from "./status";

const start = "2026-12-10T04:00:00Z";
const end = "2026-12-10T06:00:00Z";
const at = (iso: string) => new Date(iso);

describe("effectiveExamStatus (vaqt bo'yicha holat)", () => {
  it("boshlanishdan oldin — rejalashtirilgan", () => {
    expect(effectiveExamStatus("scheduled", start, end, at("2026-12-10T03:59:59Z"))).toBe(
      "scheduled",
    );
  });
  it("boshlanish vaqtida va oraliqda — faol", () => {
    expect(effectiveExamStatus("scheduled", start, end, at(start))).toBe("active");
    expect(effectiveExamStatus("scheduled", start, end, at("2026-12-10T05:00:00Z"))).toBe("active");
  });
  it("tugash vaqtida va keyin — yakunlangan (saqlangan holat scheduled yoki active bo'lsa ham)", () => {
    expect(effectiveExamStatus("scheduled", start, end, at(end))).toBe("completed");
    expect(effectiveExamStatus("active", start, end, at("2026-12-11T00:00:00Z"))).toBe("completed");
  });
  it("qoralama va arxiv vaqtga bog'liq emas", () => {
    expect(effectiveExamStatus("draft", start, end, at("2026-12-11T00:00:00Z"))).toBe("draft");
    expect(effectiveExamStatus("archived", start, end, at("2026-12-10T05:00:00Z"))).toBe(
      "archived",
    );
  });
});
