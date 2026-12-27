import "server-only";

import { serverEnv } from "@/lib/env/server";
import { log } from "@/lib/log";

import {
  FallbackRateLimiter,
  MemoryRateLimiter,
  UpstashRateLimiter,
  type RateLimiter,
} from "./index";

let limiter: RateLimiter | undefined;

/**
 * Muhitga qarab limiter: Upstash sozlangan bo'lsa — Redis (nosozlikda xotiraga o'tadi), aks holda xotira.
 */
export function getRateLimiter(): RateLimiter {
  if (limiter) return limiter;
  const env = serverEnv();
  const memory = new MemoryRateLimiter();
  limiter =
    env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN
      ? new FallbackRateLimiter(
          new UpstashRateLimiter(env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN),
          memory,
          (err) =>
            log.error("rate_limit.redis_failed", { note: "xotiradagi limiterga o'tildi", err }),
        )
      : memory;
  return limiter;
}
