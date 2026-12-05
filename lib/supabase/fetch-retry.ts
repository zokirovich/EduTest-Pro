/**
 * Supabase so'rovlari uchun tarmoq uzilishiga chidamli fetch.
 *
 * Faqat TARMOQ xatosi (javob umuman kelmagan: `TypeError: fetch failed`) bo'lganda qayta uriniladi
 * va faqat xavfsiz (takrorlansa natija o'zgarmaydigan) so'rovlar uchun:
 *   - GET / HEAD (o'qish),
 *   - faqat o'qiydigan RPC'lar (ro'yxat quyida).
 * Yozuvchi so'rovlar (INSERT/UPDATE, auth_throttle_hit, grade_attempt) qayta yuborilmaydi —
 * aks holda bir amal ikki marta bajarilishi mumkin.
 */
export const READ_ONLY_RPCS = [
  "resolve_login_email",
  "auth_throttle_status",
  "dashboard_teacher",
  "dashboard_student",
] as const;

type FetchFn = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

function requestInfo(
  input: RequestInfo | URL,
  init?: RequestInit,
): { method: string; url: string } {
  if (typeof input === "string")
    return { method: (init?.method ?? "GET").toUpperCase(), url: input };
  if (input instanceof URL)
    return { method: (init?.method ?? "GET").toUpperCase(), url: input.href };
  return { method: (init?.method ?? input.method ?? "GET").toUpperCase(), url: input.url };
}

export function isRetryableRequest(input: RequestInfo | URL, init?: RequestInit): boolean {
  const { method, url } = requestInfo(input, init);
  if (method === "GET" || method === "HEAD") return true;
  return READ_ONLY_RPCS.some((name) => url.includes(`/rest/v1/rpc/${name}`));
}

export function createRetryingFetch(
  base: FetchFn = (input, init) => fetch(input, init),
  { retries = 3, baseDelayMs = 500 }: { retries?: number; baseDelayMs?: number } = {},
): FetchFn {
  return async (input, init) => {
    const retryable = isRetryableRequest(input, init);
    for (let attempt = 0; ; attempt++) {
      try {
        return await base(input, init);
      } catch (err) {
        const aborted = init?.signal?.aborted ?? false;
        if (!retryable || aborted || attempt >= retries) throw err;
        await new Promise((resolve) => setTimeout(resolve, baseDelayMs * 2 ** attempt));
      }
    }
  };
}

/** Supabase klientlari uchun umumiy nusxa: 3 qayta urinish, 0.5s → 1s → 2s (jami ~3.5s kutish). */
export const supabaseFetch = createRetryingFetch();
