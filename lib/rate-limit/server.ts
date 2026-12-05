import "server-only";

import { serverEnv } from "@/lib/env/server";

import { MemoryRateLimiter, UpstashRateLimiter, type RateLimiter } from "./index";

let limiter: RateLimiter | undefined;

/** Muhitga qarab limiter: Upstash sozlangan bo'lsa — Redis, aks holda xotira. */
export function getRateLimiter(): RateLimiter {
  if (limiter) return limiter;
  const env = serverEnv();
  limiter =
    env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN
      ? new UpstashRateLimiter(env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN)
      : new MemoryRateLimiter();
  return limiter;
}
