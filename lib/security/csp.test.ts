import { describe, expect, it } from "vitest";

import { buildCsp } from "./csp";

function directive(csp: string, name: string): string {
  return csp.split("; ").find((d) => d.startsWith(`${name} `)) ?? "";
}

describe("buildCsp", () => {
  const prod = buildCsp({ nonce: "abc123", isDev: false, supabaseUrl: "https://xyz.supabase.co" });

  it("skriptlar faqat nonce bilan, unsafe-inline/eval yo'q", () => {
    const script = directive(prod, "script-src");
    expect(script).toContain("'nonce-abc123'");
    expect(script).toContain("'strict-dynamic'");
    expect(script).not.toContain("unsafe-inline");
    expect(script).not.toContain("unsafe-eval");
  });

  it("iframe ichida ochish taqiqlangan (clickjacking)", () => {
    expect(directive(prod, "frame-ancestors")).toBe("frame-ancestors 'none'");
    expect(directive(prod, "object-src")).toBe("object-src 'none'");
  });

  it("Supabase'ga ulanishga ruxsat (https va wss)", () => {
    const connect = directive(prod, "connect-src");
    expect(connect).toContain("https://xyz.supabase.co");
    expect(connect).toContain("wss://xyz.supabase.co");
  });

  it("production'da HTTPS'ga majburlash, dev'da HMR uchun eval", () => {
    expect(prod).toContain("upgrade-insecure-requests");
    const dev = buildCsp({ nonce: "n", isDev: true });
    expect(directive(dev, "script-src")).toContain("'unsafe-eval'");
    expect(dev).not.toContain("upgrade-insecure-requests");
  });
});
