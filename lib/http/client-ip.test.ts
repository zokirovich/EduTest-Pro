import { describe, expect, it } from "vitest";

import { ipSource, isValidIp, normalizeIp, resolveClientIp } from "./client-ip";

function headers(values: Record<string, string>) {
  const map = new Map(Object.entries(values).map(([k, v]) => [k.toLowerCase(), v]));
  return { get: (name: string) => map.get(name.toLowerCase()) ?? null };
}

describe("isValidIp", () => {
  it("to'g'ri va noto'g'ri manzillar", () => {
    for (const ok of [
      "0.0.0.0",
      "255.255.255.255",
      "10.0.0.1",
      "::",
      "::1",
      "fe80::1",
      "2001:db8:0:0:0:0:2:1",
      "::ffff:192.168.1.1",
    ]) {
      expect(isValidIp(ok), ok).toBe(true);
    }
    for (const bad of [
      "256.1.1.1",
      "1.2.3",
      "1.2.3.4.5",
      "01.2.3.4",
      "abc",
      "1::2::3",
      "12345::1",
      "::g",
      "[::1]",
      "1.2.3.4 ",
    ]) {
      expect(isValidIp(bad), bad).toBe(false);
    }
  });
});

describe("normalizeIp", () => {
  it("IPv4 va IPv6 ni qabul qiladi", () => {
    expect(normalizeIp(" 203.0.113.5 ")).toBe("203.0.113.5");
    expect(normalizeIp("2001:DB8::1")).toBe("2001:db8::1");
    expect(normalizeIp("::1")).toBe("::1");
    expect(normalizeIp("::ffff:127.0.0.1")).toBe("::ffff:127.0.0.1");
  });

  it("portni va IPv6 qavslarini olib tashlaydi", () => {
    expect(normalizeIp("203.0.113.5:8080")).toBe("203.0.113.5");
    expect(normalizeIp("[2001:db8::1]:443")).toBe("2001:db8::1");
  });

  it("IP bo'lmagan matnni rad etadi (cheksiz kalit yaratib bo'lmaydi)", () => {
    expect(normalizeIp("hacker")).toBeNull();
    expect(normalizeIp("1.2.3.4; DROP TABLE")).toBeNull();
    expect(normalizeIp("999.1.1.1")).toBeNull();
    expect(normalizeIp("a".repeat(500))).toBeNull();
    expect(normalizeIp("")).toBeNull();
    expect(normalizeIp(null)).toBeNull();
  });
});

describe("resolveClientIp", () => {
  const spoofed = headers({
    "x-forwarded-for": "6.6.6.6, 203.0.113.5",
    "x-real-ip": "203.0.113.5",
  });

  it("Vercel'da mijoz yozgan x-forwarded-for emas, x-real-ip olinadi", () => {
    expect(resolveClientIp(spoofed, { onVercel: true })).toBe("203.0.113.5");
  });

  it("Vercel'da x-real-ip bo'lmasa x-forwarded-for (Vercel uni ham o'zi yozadi)", () => {
    expect(
      resolveClientIp(headers({ "x-forwarded-for": "198.51.100.7" }), { onVercel: true }),
    ).toBe("198.51.100.7");
  });

  it("TRUSTED_IP_HEADER berilsa faqat o'sha header, boshqalari e'tiborsiz", () => {
    const h = headers({
      "x-forwarded-for": "6.6.6.6",
      "x-real-ip": "7.7.7.7",
      "cf-connecting-ip": "198.51.100.9",
    });
    expect(resolveClientIp(h, { onVercel: true, trustedHeader: "cf-connecting-ip" })).toBe(
      "198.51.100.9",
    );
    expect(
      resolveClientIp(headers({ "x-forwarded-for": "6.6.6.6" }), {
        onVercel: false,
        trustedHeader: "cf-connecting-ip",
      }),
    ).toBeNull();
  });

  it("lokal rejimda x-forwarded-for ning birinchi qiymati", () => {
    expect(resolveClientIp(headers({ "x-forwarded-for": "::1" }), { onVercel: false })).toBe("::1");
  });

  it("soxta qiymat har qanday rejimda null bo'ladi", () => {
    const junk = headers({ "x-forwarded-for": "salom-dunyo", "x-real-ip": "<script>" });
    expect(resolveClientIp(junk, { onVercel: false })).toBeNull();
    expect(resolveClientIp(junk, { onVercel: true })).toBeNull();
  });

  it("manba turini qaytaradi", () => {
    expect(ipSource({ onVercel: false })).toBe("forwarded-unverified");
    expect(ipSource({ onVercel: true })).toBe("vercel");
    expect(ipSource({ onVercel: true, trustedHeader: "x-real-ip" })).toBe("trusted-header");
  });
});
