import { describe, expect, it } from "vitest";

import { createDwellTracker, parseStoredDwell } from "@/features/exam-taking/lib/dwell";
import { safeLink } from "@/features/notifications/lib/link";

import { fitText, pdfSafeText } from "./pdf-text";

describe("PDF matni (WinAnsi)", () => {
  it("o'zbek apostroflari va tirelar oddiy belgiga o'tadi", () => {
    expect(pdfSafeText("Oʻzbekiston — gʻalaba ‘test’ “ha”")).toBe(
      `O'zbekiston - g'alaba 'test' "ha"`,
    );
  });

  it("kirill → lotin (o'zbek qoidalari), katta harf saqlanadi", () => {
    expect(pdfSafeText("Тошматов Ғайрат Ўктамович")).toBe("Toshmatov G'ayrat O'ktamovich");
    expect(pdfSafeText("Шаҳло Юсупова")).toBe("Shahlo Yusupova");
  });

  it("qo'llab-quvvatlanmaydigan belgi — ?, boshqaruv belgilari olib tashlanadi", () => {
    expect(pdfSafeText("A\u0007B 😀 中")).toBe("AB ? ?");
    expect(pdfSafeText("x", new Set([0x78]))).toBe("x");
    expect(pdfSafeText("é", new Set([0x78]))).toBe("?");
    expect(pdfSafeText("é")).toBe("é");
  });

  it("matnni ustunga sig'dirish", () => {
    const measure = (s: string) => s.length * 5;
    expect(fitText("Qisqa", 100, measure)).toBe("Qisqa");
    expect(fitText("Juda uzun familiya va ism", 60, measure)).toBe("Juda uzun...");
    expect(measure(fitText("Juda uzun familiya va ism", 60, measure))).toBeLessThanOrEqual(60);
    expect(fitText("Uzun", 4, measure)).toBe("");
  });
});

describe("savol vaqti (dwell) hisoblagichi", () => {
  it("faol savolga vaqt qo'shiladi, yashirin oynada to'xtaydi, saqlangan qiymatdan davom etadi", () => {
    let now = 0;
    const tr = createDwellTracker({ q1: 2_000, bad: Number.NaN }, () => now);
    tr.setActive("q1");
    now += 10_000;
    tr.setActive("q2");
    now += 5_500;
    tr.setPaused(true);
    now += 60_000; // boshqa tabda — hisoblanmaydi
    tr.setPaused(false);
    now += 1_000;
    expect(tr.seconds()).toEqual({ q1: 12, q2: 6 });
    expect(tr.rawMs()).toEqual({ q1: 12_000, q2: 6_500 });
    tr.setActive(null);
    now += 99_000;
    expect(tr.seconds()).toEqual({ q1: 12, q2: 6 });
  });

  it("localStorage qiymati buzilgan bo'lsa — bo'sh", () => {
    expect(parseStoredDwell(null)).toEqual({});
    expect(parseStoredDwell("{oops")).toEqual({});
    expect(parseStoredDwell("[1,2]")).toEqual({});
    expect(parseStoredDwell('{"a": 5, "b": -1, "c": "x"}')).toEqual({ a: 5 });
  });
});

describe("bildirishnoma havolasi", () => {
  it("faqat ilova ichidagi nisbiy yo'l", () => {
    expect(safeLink("/teacher/results?exam=abc-1")).toBe("/teacher/results?exam=abc-1");
    expect(safeLink("//evil.uz")).toBeNull();
    expect(safeLink("https://evil.uz")).toBeNull();
    expect(safeLink("/a b")).toBeNull();
    expect(safeLink(null)).toBeNull();
  });
});
