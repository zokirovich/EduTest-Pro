/**
 * Supabase so'rovlari uchun tarmoq uzilishiga chidamli fetch.
 *
 * Qachon qayta uriniladi: javob umuman kelmagan (`TypeError: fetch failed` — ulanish uzildi yoki
 * vaqt tugadi) yoki shlyuz/proksi vaqtinchalik xatosi (502/503/504, Cloudflare 520–524). Bunday
 * holda so'rov serverda bajarilgan-bajarilmagani NOMA'LUM, shuning uchun faqat takrorlansa natija
 * o'zgarmaydigan (idempotent) so'rovlar qayta yuboriladi:
 *   - GET / HEAD (o'qish);
 *   - jadvalga PATCH / DELETE (PostgREST qiymatni "o'rnatadi", oshirmaydi; o'chirilgan qator
 *     qayta o'chirilmaydi — takror so'rov holatni o'zgartirmaydi);
 *   - faqat o'qiydigan RPC'lar va idempotent RPC'lar (ro'yxatlar quyida);
 *   - auth admin PUT (foydalanuvchi atributlarini o'rnatish, masalan bloklash).
 * Qayta YUBORILMAYDI: INSERT (POST /rest/v1/<jadval>), boshqa RPC'lar (auth_throttle_hit,
 * grade_attempt, create_students ...), auth admin POST/DELETE, kirish (token). Ular uchun chaqiruvchi
 * idempotentlik kaliti bilan o'zi qayta urinadi (`transient.ts`, `auth-users.ts`: oldindan
 * yaratilgan ID va natijani tekshirish).
 */
export const READ_ONLY_RPCS = [
  "resolve_login_email",
  "auth_throttle_status",
  "dashboard_teacher",
  "dashboard_student",
  "taken_logins",
  "list_students",
  "list_classes",
  "list_banks",
  "list_questions",
  "question_in_use",
  "list_exams",
  "get_exam",
  "exam_form_options",
] as const;

/**
 * Takrorlansa holat o'zgarmaydigan yozuvchi RPC'lar: qiymatni o'rnatadi yoki "allaqachon bajarilgan"
 * bo'lsa xato emas, `false` qaytaradi (SQL'da tekshirilgan).
 */
export const IDEMPOTENT_RPCS = [
  "update_student",
  "set_student_active",
  "soft_delete_student",
  "soft_delete_class",
] as const;

/** Javob kelgan, lekin u shlyuz/proksidan: so'rov serverga yetgan-yetmagani noma'lum. */
export const TRANSIENT_HTTP_STATUSES: ReadonlySet<number> = new Set([
  502, 503, 504, 520, 521, 522, 523, 524,
]);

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

function pathOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url.split("?")[0] ?? url;
  }
}

const RPC_PATH = /\/rest\/v1\/rpc\/([A-Za-z0-9_]+)\/?$/;
const TABLE_PATH = /\/rest\/v1\/[A-Za-z0-9_]+\/?$/;
const AUTH_ADMIN_USER_PATH = /\/auth\/v1\/admin\/users\/[^/]+\/?$/;

export function isRetryableRequest(input: RequestInfo | URL, init?: RequestInit): boolean {
  const { method, url } = requestInfo(input, init);
  if (method === "GET" || method === "HEAD") return true;
  const path = pathOf(url);

  const rpc = RPC_PATH.exec(path)?.[1];
  if (rpc) {
    return (
      method === "POST" &&
      ((READ_ONLY_RPCS as readonly string[]).includes(rpc) ||
        (IDEMPOTENT_RPCS as readonly string[]).includes(rpc))
    );
  }
  if (TABLE_PATH.test(path)) return method === "PATCH" || method === "DELETE";
  if (AUTH_ADMIN_USER_PATH.test(path)) return method === "PUT";
  return false;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function createRetryingFetch(
  base: FetchFn = (input, init) => fetch(input, init),
  {
    retries = 3,
    baseDelayMs = 500,
    sleep = defaultSleep,
  }: { retries?: number; baseDelayMs?: number; sleep?: (ms: number) => Promise<void> } = {},
): FetchFn {
  return async (input, init) => {
    const retryable = isRetryableRequest(input, init);
    for (let attempt = 0; ; attempt++) {
      // Qaror javobdan keyin qabul qilinadi: so'rov davomida bekor qilingan bo'lishi mumkin
      const canRetry = () => retryable && attempt < retries && !(init?.signal?.aborted ?? false);
      let res: Response;
      try {
        res = await base(input, init);
      } catch (err) {
        if (!canRetry()) throw err;
        await sleep(baseDelayMs * 2 ** attempt);
        continue;
      }
      if (TRANSIENT_HTTP_STATUSES.has(res.status) && canRetry()) {
        // Ulanish bo'shatilsin: javob tanasi o'qilmaydi
        await res.body?.cancel().catch(() => undefined);
        await sleep(baseDelayMs * 2 ** attempt);
        continue;
      }
      return res;
    }
  };
}

/** Supabase klientlari uchun umumiy nusxa: 3 qayta urinish, 0.5s → 1s → 2s (jami ~3.5s kutish). */
export const supabaseFetch = createRetryingFetch();
