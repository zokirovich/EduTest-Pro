import type { NextConfig } from "next";

import { assertServerEnv } from "./lib/env/schema";

// Muhit o'zgaruvchilari yetishmasa yoki noto'g'ri bo'lsa, `next dev` / `next build`
// shu yerning o'zida to'xtaydi (Next .env fayllarini config'dan oldin yuklaydi).
assertServerEnv(process.env);

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // PDF o'qish kutubxonasi bundle qilinmaydi (Node'da node_modules'dan yuklanadi).
  serverExternalPackages: ["pdfjs-dist"],
  experimental: {
    // O'quvchilar importi: fayl 1 MB gacha (+ multipart sarlavhalar). Standart chegara 1 MB.
    serverActions: { bodySizeLimit: "2mb" },
  },
  // Dev belgisi sidebar pastidagi "Chiqish" tugmasini yopmasin.
  devIndicators: { position: "bottom-right" },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
