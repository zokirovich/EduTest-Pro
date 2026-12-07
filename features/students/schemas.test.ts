import { describe, expect, it } from "vitest";

import { createStudentSchema, updateStudentSchema } from "./schemas";

// Demo ma'lumotlar (seed.sql) ID lari md5 dan olingan: Postgres uchun to'g'ri uuid, lekin RFC
// versiya/variant bitlari yo'q. Ilova ularni ham qabul qilishi shart (z.uuid() rad etardi).
const DEMO_CLASS_ID = "a41b71eb-cf34-b83f-f587-c3bc93bce342";
const RFC_ID = "0b6c1a2e-1111-4111-8111-111111111111";
const base = { lastName: "Samandarov", firstName: "Shokir", login: "sam.shokir" };

describe("o'quvchi sxemasi — sinf ID", () => {
  it("demo (md5) va oddiy UUID ikkalasi ham qabul qilinadi", () => {
    expect(createStudentSchema.safeParse({ ...base, classId: DEMO_CLASS_ID }).success).toBe(true);
    expect(createStudentSchema.safeParse({ ...base, classId: RFC_ID }).success).toBe(true);
    expect(
      updateStudentSchema.safeParse({ ...base, studentId: DEMO_CLASS_ID, classId: DEMO_CLASS_ID })
        .success,
    ).toBe(true);
  });

  it("bo'sh yoki noto'g'ri qiymat — 'Sinfni tanlang'", () => {
    for (const classId of ["", "9-B", "abc"]) {
      const r = createStudentSchema.safeParse({ ...base, classId });
      expect(r.success).toBe(false);
      if (!r.success) expect(r.error.issues[0]?.message).toBe("Sinfni tanlang");
    }
  });
});
