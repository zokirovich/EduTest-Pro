import { describe, expect, it } from "vitest";

import {
  secureRandomInt,
  secureReadableCode,
  secureSample,
  secureShuffle,
  secureToken,
} from "./crypto-random";

describe("secureRandomInt", () => {
  it("chegaradan chiqmaydi", () => {
    for (let i = 0; i < 5000; i++) {
      const v = secureRandomInt(7);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(7);
      expect(Number.isInteger(v)).toBe(true);
    }
  });

  it("taxminan tekis taqsimlangan (chi-kvadrat)", () => {
    const n = 6;
    const draws = 60_000;
    const counts = new Array<number>(n).fill(0);
    for (let i = 0; i < draws; i++) counts[secureRandomInt(n)]!++;
    const expected = draws / n;
    const chi2 = counts.reduce((acc, c) => acc + (c - expected) ** 2 / expected, 0);
    // 5 erkinlik darajasi, p=0.001 kritik qiymat ≈ 20.5
    expect(chi2).toBeLessThan(20.5);
  });

  it("noto'g'ri argumentni rad etadi", () => {
    expect(() => secureRandomInt(0)).toThrow(RangeError);
    expect(() => secureRandomInt(-3)).toThrow(RangeError);
    expect(() => secureRandomInt(2.5)).toThrow(RangeError);
  });

  it("maxExclusive=1 da doim 0", () => {
    expect(secureRandomInt(1)).toBe(0);
  });
});

describe("secureShuffle", () => {
  it("elementlarni yo'qotmaydi va aslini o'zgartirmaydi", () => {
    const original = Array.from({ length: 50 }, (_, i) => i);
    const copy = original.slice();
    const shuffled = secureShuffle(original);
    expect(original).toEqual(copy);
    expect(shuffled.slice().sort((a, b) => a - b)).toEqual(original);
  });

  it("tartibni haqiqatan o'zgartiradi", () => {
    const original = Array.from({ length: 30 }, (_, i) => i);
    const sameCount = Array.from({ length: 20 }, () => secureShuffle(original)).filter(
      (s) => s.join(",") === original.join(","),
    ).length;
    expect(sameCount).toBe(0);
  });
});

describe("secureSample", () => {
  it("takrorlanmaydigan k ta element qaytaradi", () => {
    const items = Array.from({ length: 100 }, (_, i) => `q${i}`);
    const sample = secureSample(items, 25);
    expect(sample).toHaveLength(25);
    expect(new Set(sample).size).toBe(25);
    for (const s of sample) expect(items).toContain(s);
  });

  it("yetarli element bo'lmasa xato", () => {
    expect(() => secureSample([1, 2, 3], 4)).toThrow(RangeError);
  });

  it("k=0 bo'sh massiv", () => {
    expect(secureSample([1, 2, 3], 0)).toEqual([]);
  });
});

describe("secureToken va secureReadableCode", () => {
  it("token base64url va yetarli uzun", () => {
    const token = secureToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(token.length).toBe(43); // 32 bayt
    expect(secureToken()).not.toBe(token);
  });

  it("kodda chalkash belgilar yo'q", () => {
    const code = secureReadableCode(128);
    expect(code).toHaveLength(128);
    expect(code).not.toMatch(/[0O1lI]/);
  });
});

describe("generateTemporaryPassword", () => {
  it("har doim parol qoidalariga mos (harf + raqam, 10 belgi, chalkash belgisiz)", async () => {
    const { generateTemporaryPassword } = await import("./crypto-random");
    const { newPasswordSchema } = await import("./auth/password");
    const seen = new Set<string>();
    for (let i = 0; i < 500; i++) {
      const p = generateTemporaryPassword();
      expect(p).toHaveLength(10);
      expect(newPasswordSchema.safeParse(p).success).toBe(true);
      expect(/[0O1lI]/.test(p)).toBe(false);
      seen.add(p);
    }
    expect(seen.size).toBe(500);
  });

  it("8 belgidan qisqa parol so'ralsa — xato", async () => {
    const { generateTemporaryPassword } = await import("./crypto-random");
    expect(() => generateTemporaryPassword(6)).toThrow();
  });
});
