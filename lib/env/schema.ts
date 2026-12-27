import { z } from "zod";

/**
 * Muhit o'zgaruvchilari sxemasi. Bu fayl "sof" (server-only emas), chunki
 * next.config.ts va testlar ham uni ishlatadi. Qiymatlarni o'qish uchun:
 *   - serverda: `@/lib/env/server`
 *   - mijozda:  `@/lib/env/public`
 */

/** Bo'sh qatorni "berilmagan" deb hisoblaymiz (.env da `KEY=` holati). */
const emptyToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const requiredString = (name: string, min = 1) =>
  z.preprocess(
    emptyToUndefined,
    z
      .string({ error: `${name} berilmagan` })
      .min(min, { error: `${name} juda qisqa (kamida ${min} belgi)` }),
  );

const requiredUrl = (name: string) =>
  z.preprocess(
    emptyToUndefined,
    z.url({ error: `${name} to'g'ri URL bo'lishi kerak (masalan https://xxxx.supabase.co)` }),
  );

const optionalString = z.preprocess(emptyToUndefined, z.string().min(1).optional());
const optionalUrl = z.preprocess(emptyToUndefined, z.url().optional());

export const publicEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: requiredUrl("NEXT_PUBLIC_SUPABASE_URL"),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: requiredString("NEXT_PUBLIC_SUPABASE_ANON_KEY", 20),
  NEXT_PUBLIC_APP_URL: z.preprocess(emptyToUndefined, z.url().default("http://localhost:3000")),
});

export const serverEnvSchema = publicEnvSchema
  .extend({
    SUPABASE_SERVICE_ROLE_KEY: requiredString("SUPABASE_SERVICE_ROLE_KEY", 20),
    UPSTASH_REDIS_REST_URL: optionalUrl,
    UPSTASH_REDIS_REST_TOKEN: optionalString,
    /** Skanerlangan PDF uchun OCR (ocr.space). Berilmasa — "OCR sozlanmagan" holati ko'rsatiladi. */
    OCR_SPACE_API_KEY: optionalString,
    /** ocr.space tili: "auto" (Engine 2, lotin), "eng", "rus" ... */
    /**
     * Mijoz IP manzili olinadigan ishonchli header (o'z proxy'ingiz qo'yadigan), masalan "cf-connecting-ip".
     * Vercel'da shart emas (x-real-ip ishlatiladi). Batafsil: lib/http/client-ip.ts
     */
    TRUSTED_IP_HEADER: z.preprocess(
      (v) => (typeof v === "string" ? emptyToUndefined(v.trim().toLowerCase()) : v),
      z
        .string()
        .regex(/^[a-z0-9-]{2,64}$/, {
          error: "TRUSTED_IP_HEADER faqat header nomi bo'lsin (masalan x-real-ip)",
        })
        .optional(),
    ),
    /** Sentry (ixtiyoriy): https://<kalit>@o123.ingest.sentry.io/456 — bo'sh bo'lsa xatolar faqat logga yoziladi. */
    SENTRY_DSN: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .regex(/^https:\/\/[^@\s]+@[^/\s]+\/\d+$/, {
          error: "SENTRY_DSN formati: https://<kalit>@<host>/<loyiha raqami>",
        })
        .optional(),
    ),
    OCR_SPACE_LANGUAGE: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .regex(/^[a-z]{3,4}$/)
        .default("auto"),
    ),
  })
  .superRefine((env, ctx) => {
    const hasUrl = Boolean(env.UPSTASH_REDIS_REST_URL);
    const hasToken = Boolean(env.UPSTASH_REDIS_REST_TOKEN);
    if (hasUrl !== hasToken) {
      ctx.addIssue({
        code: "custom",
        path: [hasUrl ? "UPSTASH_REDIS_REST_TOKEN" : "UPSTASH_REDIS_REST_URL"],
        message: "UPSTASH_REDIS_REST_URL va UPSTASH_REDIS_REST_TOKEN birga berilishi kerak",
      });
    }
    if (env.SUPABASE_SERVICE_ROLE_KEY === env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
      ctx.addIssue({
        code: "custom",
        path: ["SUPABASE_SERVICE_ROLE_KEY"],
        message: "SUPABASE_SERVICE_ROLE_KEY anon kalit bilan bir xil bo'lmasligi kerak",
      });
    }
  });

export type PublicEnv = z.infer<typeof publicEnvSchema>;
export type ServerEnv = z.infer<typeof serverEnvSchema>;

type EnvSource = Record<string, string | undefined>;

export class EnvValidationError extends Error {
  constructor(public readonly problems: string[]) {
    super(
      [
        "",
        "❌ Muhit o'zgaruvchilari noto'g'ri yoki yetishmaydi:",
        ...problems.map((p) => `   • ${p}`),
        "",
        "   .env.example faylidan nusxa oling:  Copy-Item .env.example .env.local",
        "   va qiymatlarni Supabase Dashboard -> Project Settings -> API dan to'ldiring.",
        "",
      ].join("\n"),
    );
    this.name = "EnvValidationError";
  }
}

function formatIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const key = issue.path.join(".") || "(umumiy)";
    return `${key}: ${issue.message}`;
  });
}

/**
 * Service role kaliti hech qanday NEXT_PUBLIC_ o'zgaruvchida takrorlanmasligini tekshiradi
 * (aks holda u brauzer bundle'iga tushib qoladi).
 */
function findLeakedServiceKey(source: EnvSource, serviceKey: string | undefined): string[] {
  if (!serviceKey) return [];
  return Object.entries(source)
    .filter(([key, value]) => key.startsWith("NEXT_PUBLIC_") && value === serviceKey)
    .map(([key]) => `${key}: service role kaliti NEXT_PUBLIC_ o'zgaruvchiga qo'yilgan — XAVFLI`);
}

export function parseServerEnv(source: EnvSource): ServerEnv {
  const result = serverEnvSchema.safeParse(source);
  const leaks = findLeakedServiceKey(source, source.SUPABASE_SERVICE_ROLE_KEY);
  if (!result.success || leaks.length > 0) {
    throw new EnvValidationError([...(result.success ? [] : formatIssues(result.error)), ...leaks]);
  }
  return result.data;
}

export function parsePublicEnv(source: EnvSource): PublicEnv {
  const result = publicEnvSchema.safeParse(source);
  if (!result.success) throw new EnvValidationError(formatIssues(result.error));
  return result.data;
}

/** next.config.ts da chaqiriladi: xato bo'lsa server ishga tushmaydi. */
export function assertServerEnv(source: EnvSource): void {
  parseServerEnv(source);
}
