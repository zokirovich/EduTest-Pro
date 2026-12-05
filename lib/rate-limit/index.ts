/**
 * Rate limiting: fixed-window hisoblagich.
 *  - MemoryRateLimiter: bitta server jarayoni uchun (lokal ishlab chiqish, testlar).
 *  - UpstashRateLimiter: Vercel kabi ko'p instansiyali muhit uchun (Upstash Redis REST).
 * Tanlov `@/lib/rate-limit/server` da muhitga qarab qilinadi.
 */

export type RateLimitRule = {
  /** Oyna ichida ruxsat etilgan so'rovlar soni. */
  limit: number;
  /** Oyna uzunligi (ms). */
  windowMs: number;
};

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  /** Oyna tugaydigan vaqt (epoch ms). */
  resetAt: number;
};

export interface RateLimiter {
  check(key: string, rule: RateLimitRule): Promise<RateLimitResult>;
}

function assertRule(rule: RateLimitRule) {
  if (!Number.isInteger(rule.limit) || rule.limit < 1)
    throw new RangeError("limit >= 1 bo'lishi kerak");
  if (!Number.isInteger(rule.windowMs) || rule.windowMs < 1000) {
    throw new RangeError("windowMs >= 1000 bo'lishi kerak");
  }
}

export class MemoryRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly maxKeys = 50_000,
  ) {}

  async check(key: string, rule: RateLimitRule): Promise<RateLimitResult> {
    assertRule(rule);
    const now = this.now();
    let bucket = this.buckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      if (this.buckets.size >= this.maxKeys) this.evictExpired(now);
      bucket = { count: 0, resetAt: now + rule.windowMs };
      this.buckets.set(key, bucket);
    }

    bucket.count += 1;
    return {
      allowed: bucket.count <= rule.limit,
      remaining: Math.max(0, rule.limit - bucket.count),
      resetAt: bucket.resetAt,
    };
  }

  private evictExpired(now: number) {
    for (const [k, b] of this.buckets) if (b.resetAt <= now) this.buckets.delete(k);
    // Hammasi hali amal qilayotgan bo'lsa, eng eskisini o'chiramiz (xotira cheksiz o'smasin).
    if (this.buckets.size >= this.maxKeys) {
      const firstKey = this.buckets.keys().next().value;
      if (firstKey !== undefined) this.buckets.delete(firstKey);
    }
  }
}

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export class UpstashRateLimiter implements RateLimiter {
  constructor(
    private readonly url: string,
    private readonly token: string,
    private readonly prefix = "edutest:rl:",
    private readonly fetchImpl: FetchLike = (input, init) => fetch(input, init),
    private readonly now: () => number = Date.now,
  ) {}

  async check(key: string, rule: RateLimitRule): Promise<RateLimitResult> {
    assertRule(rule);
    const windowId = Math.floor(this.now() / rule.windowMs);
    const redisKey = `${this.prefix}${key}:${windowId}`;
    const resetAt = (windowId + 1) * rule.windowMs;

    const res = await this.fetchImpl(`${this.url.replace(/\/$/, "")}/pipeline`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
      body: JSON.stringify([
        ["INCR", redisKey],
        ["PEXPIRE", redisKey, String(rule.windowMs)],
      ]),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Upstash rate limit so'rovi muvaffaqiyatsiz: HTTP ${res.status}`);

    const body = (await res.json()) as Array<{ result?: unknown; error?: string }>;
    const count = Number(body[0]?.result);
    if (!Number.isFinite(count)) throw new Error("Upstash javobi kutilgan formatda emas");

    return { allowed: count <= rule.limit, remaining: Math.max(0, rule.limit - count), resetAt };
  }
}
