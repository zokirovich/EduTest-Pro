import { describe, expect, it } from "vitest";

import {
  auditEntityHref,
  auditListSchema,
  auditParamsSchema,
  auditParamsToQuery,
  hasAuditFilters,
} from "./schemas";

const ID = "6f1c2b3a-1111-4a2b-8c3d-1234567890ab";

describe("auditParamsSchema", () => {
  it("to'g'ri qiymatlarni qabul qiladi", () => {
    const p = auditParamsSchema.parse({
      q: "  aziz ",
      category: "attempt",
      status: "denied",
      from: "2026-12-01",
      to: "2026-12-31",
      page: "3",
    });
    expect(p).toEqual({
      q: "aziz",
      category: "attempt",
      status: "denied",
      from: "2026-12-01",
      to: "2026-12-31",
      page: 3,
    });
  });

  it("noto'g'ri qiymatlar sahifani yiqitmaydi — standartga tushadi", () => {
    const p = auditParamsSchema.parse({
      q: "x".repeat(500),
      category: "hack",
      status: "<script>",
      from: "2026-13-45",
      to: "kecha",
      page: "-2",
    });
    expect(p).toEqual({
      q: undefined,
      category: undefined,
      status: undefined,
      from: undefined,
      to: undefined,
      page: undefined,
    });
  });
});

describe("auditParamsToQuery / hasAuditFilters", () => {
  it("standart qiymatlar URL'ga yozilmaydi", () => {
    const p = auditParamsSchema.parse({ category: "all", status: "all", q: "" });
    expect(auditParamsToQuery(p)).toEqual({
      q: undefined,
      category: undefined,
      status: undefined,
      from: undefined,
      to: undefined,
    });
    expect(hasAuditFilters(p)).toBe(false);
  });

  it("filtr bo'lsa true", () => {
    expect(hasAuditFilters(auditParamsSchema.parse({ status: "error" }))).toBe(true);
    expect(hasAuditFilters(auditParamsSchema.parse({ from: "2026-12-01" }))).toBe(true);
  });
});

describe("auditEntityHref", () => {
  it("ma'lum turlar uchun havola", () => {
    expect(auditEntityHref("exam", ID)).toBe(`/teacher/exams/${ID}`);
    expect(auditEntityHref("exam_attempt", ID)).toBe(`/teacher/results/${ID}`);
    expect(auditEntityHref("question_bank", ID)).toBe(`/teacher/banks/${ID}`);
    expect(auditEntityHref("profile", ID)).toBe(`/teacher/students/${ID}`);
  });

  it("noma'lum tur, yaroqsiz id yoki bo'sh qiymat — havola yo'q", () => {
    expect(auditEntityHref("session", ID)).toBeNull();
    expect(auditEntityHref("exam", "javascript:alert(1)")).toBeNull();
    expect(auditEntityHref("exam", "../../admin")).toBeNull();
    expect(auditEntityHref(null, ID)).toBeNull();
    expect(auditEntityHref("exam", null)).toBeNull();
  });
});

describe("auditListSchema", () => {
  it("bazadagi javobni tekshiradi", () => {
    const parsed = auditListSchema.parse({
      page: 1,
      pageSize: 50,
      total: 1,
      isAdmin: false,
      rows: [
        {
          id: ID,
          createdAt: "2026-12-26T10:00:00+05:00",
          action: "attempt.start",
          category: "attempt",
          status: "success",
          actorId: ID,
          actorName: "Talaba Bir",
          actorLogin: "talaba1",
          actorRole: "student",
          isMe: false,
          entityType: "exam_attempt",
          entityId: ID,
          metadata: {},
          ip: null,
        },
      ],
    });
    expect(parsed.rows[0]?.action).toBe("attempt.start");
    expect(() => auditListSchema.parse({ ...parsed, rows: [{ id: 1 }] })).toThrow();
  });
});
