# ADR 0001: Texnologiyalar steki

- **Holat:** Qabul qilingan
- **Sana:** 2026-12-04

## Kontekst

Maktab va o'quv markazlari uchun online imtihon platformasi kerak: bir vaqtda yuzlab o'quvchi,
qat'iy xavfsizlik (javoblar sizib chiqmasligi, serverda baholash), kichik jamoa, arzon hosting,
o'zbek tilidagi interfeys.

## Qaror

| Qatlam        | Tanlov                                                | Sabab                                                       |
| ------------- | ----------------------------------------------------- | ----------------------------------------------------------- |
| Framework     | Next.js (App Router), React, TypeScript strict        | Server Components + Server Actions: logika serverda qoladi  |
| UI            | Tailwind CSS v4, shadcn/ui, Lucide                    | Kod loyihada (vendor lock yo'q), accessibility (Radix)      |
| Formalar      | React Hook Form + Zod                                 | Bitta Zod sxema mijozda ham, serverda ham                   |
| Jadval/grafik | TanStack Table, Recharts                              | Natijalar va analitika uchun                                |
| Backend       | Supabase: Postgres, Auth, Storage, Edge Functions     | RLS bilan baza darajasida himoya, boshqariladigan Auth      |
| Rate limit    | Xotira (lokal) / Upstash Redis (prod, ixtiyoriy)      | Serverless'da instansiyalar ko'p — taqsimlangan hisoblagich |
| Test          | Vitest (unit), Playwright (e2e), pgTAP (RLS)          | Har qatlam uchun mos vosita                                 |
| Sifat         | ESLint, Prettier, Husky + lint-staged, GitHub Actions | Har commit va PR'da avtomatik tekshiruv                     |
| Hosting       | Vercel                                                | Next.js uchun native, preview deploy'lar                    |

## Oqibatlar

- (+) Xavfsizlik ikki qatlamda: server kod (`defineAction`) va baza (RLS).
- (+) Kam infratuzilma: bitta Next.js ilova + bitta Supabase loyiha.
- (−) Supabase'ga bog'liqlik; migratsiyalar standart SQL bo'lgani uchun xavf kichik.
- (−) Serverless'da xotiradagi rate limit ishonchsiz → prod'da Upstash tavsiya etiladi.
- (−) Lokal RLS testlari uchun Docker (Supabase CLI) kerak.

## Rad etilgan variantlar

- **Alohida Express/NestJS API** — qo'shimcha servis, deploy va auth murakkabligi.
- **Firebase** — relyatsion so'rovlar (natijalar, analitika) va SQL darajasidagi siyosatlar zaif.
- **Prisma + o'z auth** — RLS'dan voz kechish yoki uni qo'lda takrorlash kerak bo'ladi.
