/**
 * Content-Security-Policy (nonce asosida). Middleware har so'rovga yangi nonce yaratadi;
 * Next.js o'z skriptlariga shu nonce'ni avtomatik qo'yadi.
 */
export type CspOptions = {
  nonce: string;
  isDev: boolean;
  /** Supabase manzili (brauzer to'g'ridan-to'g'ri ulanadigan bo'lsa). */
  supabaseUrl?: string;
};

export function buildCsp({ nonce, isDev, supabaseUrl }: CspOptions): string {
  const supabase = supabaseUrl ? new URL(supabaseUrl) : null;
  const connect = ["'self'"];
  if (supabase) {
    connect.push(supabase.origin, `wss://${supabase.host}`);
  }
  if (isDev) connect.push("ws:");

  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    // 'strict-dynamic' — nonce'li skript yuklagan skriptlarga ishonch; 'unsafe-inline' yo'q.
    "script-src": [
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      ...(isDev ? ["'unsafe-eval'"] : []),
    ],
    // Next/Tailwind inline style'lari uchun (skriptlar emas — XSS xavfi past).
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:"],
    "font-src": ["'self'", "data:"],
    "connect-src": connect,
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
    "frame-src": ["'none'"],
    "worker-src": ["'self'", "blob:"],
    "manifest-src": ["'self'"],
  };

  const parts = Object.entries(directives).map(([k, v]) => `${k} ${v.join(" ")}`);
  if (!isDev) parts.push("upgrade-insecure-requests");
  return parts.join("; ");
}
