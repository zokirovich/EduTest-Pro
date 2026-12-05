import { describe, expect, it, vi } from "vitest";

import { FallbackRateLimiter, MemoryRateLimiter, UpstashRateLimiter } from "./index";

describe("MemoryRateLimiter", () => {
  it("limitgacha ruxsat beradi, keyin to'xtatadi, oyna tugagach tiklanadi", async () => {
    let now = 1_000_000;
    const rl = new MemoryRateLimiter(() => now);
    const rule = { limit: 3, windowMs: 60_000 };

    const results = [];
    for (let i = 0; i < 4; i++) results.push((await rl.check("k", rule)).allowed);
    expect(results).toEqual([true, true, true, false]);

    now += 60_000;
    expect((await rl.check("k", rule)).allowed).toBe(true);
  });

  it("kalitlar bir-biridan mustaqil", async () => {
    const rl = new MemoryRateLimiter(() => 0);
    const rule = { limit: 1, windowMs: 1000 };
    expect((await rl.check("a", rule)).allowed).toBe(true);
    expect((await rl.check("b", rule)).allowed).toBe(true);
    expect((await rl.check("a", rule)).allowed).toBe(false);
  });

  it("xotira cheklovidan oshmaydi", async () => {
    const rl = new MemoryRateLimiter(() => 0, 10);
    for (let i = 0; i < 100; i++) await rl.check(`k${i}`, { limit: 1, windowMs: 1000 });
    // ichki Map hajmi maxKeys dan oshmasligi kerak
    expect((rl as unknown as { buckets: Map<string, unknown> }).buckets.size).toBeLessThanOrEqual(
      10,
    );
  });

  it("noto'g'ri qoidani rad etadi", async () => {
    const rl = new MemoryRateLimiter();
    await expect(rl.check("k", { limit: 0, windowMs: 1000 })).rejects.toThrow(RangeError);
  });
});

describe("UpstashRateLimiter", () => {
  it("INCR natijasiga qarab qaror qiladi", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify([{ result: 1 }, { result: 1 }])))
      .mockResolvedValueOnce(new Response(JSON.stringify([{ result: 6 }, { result: 1 }])));
    const rl = new UpstashRateLimiter(
      "https://x.upstash.io/",
      "tok",
      "p:",
      fetchImpl,
      () => 120_000,
    );
    const rule = { limit: 5, windowMs: 60_000 };

    expect((await rl.check("login:ip:1", rule)).allowed).toBe(true);
    expect((await rl.check("login:ip:1", rule)).allowed).toBe(false);

    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("https://x.upstash.io/pipeline");
    expect(JSON.parse(init.body)[0]).toEqual(["INCR", "p:login:ip:1:2"]);
    expect(init.headers.Authorization).toBe("Bearer tok");
  });

  it("HTTP xatoda istisno tashlaydi", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response("err", { status: 500 }));
    const rl = new UpstashRateLimiter("https://x.upstash.io", "tok", "p:", fetchImpl);
    await expect(rl.check("k", { limit: 1, windowMs: 1000 })).rejects.toThrow(/HTTP 500/);
  });
});

describe("FallbackRateLimiter", () => {
  it("Upstash xato bersa xotiradagi limiterga o'tadi va xatoni xabar qiladi", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response("not found", { status: 404 }));
    const onError = vi.fn();
    const rl = new FallbackRateLimiter(
      new UpstashRateLimiter("https://x.upstash.io", "tok", "p:", fetchImpl),
      new MemoryRateLimiter(() => 0),
      onError,
    );
    const rule = { limit: 2, windowMs: 1000 };
    expect((await rl.check("k", rule)).allowed).toBe(true);
    expect((await rl.check("k", rule)).allowed).toBe(true);
    expect((await rl.check("k", rule)).allowed).toBe(false); // zaxira limiter ham cheklaydi
    expect(onError).toHaveBeenCalled();
  });

  it("asosiy limiter ishlasa zaxiraga tegmaydi", async () => {
    const primary = new MemoryRateLimiter(() => 0);
    const fallback = { check: vi.fn() };
    const rl = new FallbackRateLimiter(primary, fallback, vi.fn());
    await rl.check("k", { limit: 1, windowMs: 1000 });
    expect(fallback.check).not.toHaveBeenCalled();
  });
});
