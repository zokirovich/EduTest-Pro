# EduTest Pro

Maktab va o'quv markazlari uchun online test imtihon platformasi.
Stack: Next.js · TypeScript · Tailwind · shadcn/ui · Supabase · Vercel.

- Arxitektura: [docs/architecture.md](docs/architecture.md)
- Stek qarori: [docs/adr/0001-stack.md](docs/adr/0001-stack.md)
- Modullar: [features/README.md](features/README.md)

## Talablar

- Windows 10/11, **PowerShell**
- [Node.js 22 LTS](https://nodejs.org) (`node -v` → v20.18+ yoki v22)
- [Git for Windows](https://git-scm.com/download/win)
- Supabase loyihasi (bepul): https://supabase.com/dashboard
- (ixtiyoriy) RLS testlari uchun Docker Desktop

## O'rnatish (PowerShell)

```powershell
cd $HOME\Desktop\edutest-pro

# 1. Git (Husky pre-commit hook uchun kerak)
git init
git branch -M main

# 2. Bog'liqliklar
npm install

# 3. Muhit o'zgaruvchilari
Copy-Item .env.example .env.local
notepad .env.local
# Supabase Dashboard -> Project Settings -> API dan:
#   NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
```

> `.env.local` to'ldirilmasa server **ishga tushmaydi** va qaysi o'zgaruvchi yetishmayotganini aytadi.

## Ma'lumotlar bazasi

Batafsil: [docs/database.md](docs/database.md) (ER diagramma, jadvallar, RLS modeli).

Supabase Dashboard → **SQL Editor** → **New query** da quyidagi fayllarni **tartib bilan** bittadan
qo'yib **Run** qiling:

| #   | Fayl                                                         | Natija                                  |
| --- | ------------------------------------------------------------ | --------------------------------------- |
| 1   | `supabase/migrations/20261204000000_init.sql`                | 0-bosqich                               |
| 2   | `supabase/migrations/20261205000000_core_schema.sql`         | 20 jadval, RLS, RPC                     |
| 3   | `supabase/migrations/20261206000000_auth.sql`                | kirish himoyasi, ro'yxatdan o'tish      |
| 4   | `supabase/migrations/20261207000000_dashboards.sql`          | dashboardlar, natija ko'rinishi qoidasi |
| 5   | `supabase/migrations/20261208000000_roster.sql`              | sinflar va o'quvchilar                  |
| 6   | `supabase/migrations/20261209000000_question_bank.sql`       | savollar banki                          |
| 7   | `supabase/migrations/20261210000000_import_items_delete.sql` | import qatorlarini o'chirish            |
| 8   | `supabase/migrations/20261211000000_exams.sql`               | imtihonlar va generator                 |
| 9   | `supabase/migrations/20261212000000_exam_taking.sql`         | o'quvchi imtihon oynasi (7-bosqich)     |
| 10  | `supabase/migrations/20261213000000_grading.sql`             | avtomatik baholash (8-bosqich)          |
| 11  | `supabase/migrations/20261214000000_results_analytics.sql`   | natijalar, analitika (9-bosqich)        |
| 12  | `supabase/migrations/20261226000000_teacher_audit.sql`       | o'qituvchi audit jurnali (10-bosqich)   |
| —   | `supabase/seed/seed.sql` _(ixtiyoriy, faqat demo)_           | jadval: 1 / 1 / 2 / 20 / 12 / 12        |
| T1  | `supabase/tests/rls_test.sql`                                | `225 / 225 o'tdi · ✅ HAMMASI YASHIL`   |
| T2  | `supabase/tests/generator_test.sql`                          | `64 / 64 o'tdi · ✅ HAMMASI YASHIL`     |
| T3  | `supabase/tests/exam_taking_test.sql`                        | `43 / 43 o'tdi · ✅ HAMMASI YASHIL`     |
| T4  | `supabase/tests/grading_test.sql`                            | `43 / 43 o'tdi · ✅ HAMMASI YASHIL`     |
| T5  | `supabase/tests/results_test.sql`                            | `45 / 45 o'tdi · ✅ HAMMASI YASHIL`     |
| T6  | `supabase/tests/audit_test.sql`                              | `25 / 25 o'tdi · ✅ HAMMASI YASHIL`     |

Supabase CLI bilan (ixtiyoriy):

```powershell
npx supabase login
npx supabase link --project-ref <PROJECT_REF>
npx supabase db push
```

## Ishga tushirish

```powershell
npm run dev          # http://localhost:3000
```

Bosh sahifada **Tizim holati** kartasi: "Muhit sozlamalari" va "Supabase ulanishi" — ikkalasi
yashil bo'lsa, 0-bosqich ishlayapti. JSON ko'rinishida: http://localhost:3000/api/health

## Kirish va rollar

Batafsil: [docs/adr/0002-auth.md](docs/adr/0002-auth.md).

| Kim                                            | Qanday kiradi                      | Qayerga tushadi         |
| ---------------------------------------------- | ---------------------------------- | ----------------------- |
| O'quvchi                                       | login + **maktab kodi** + parol    | `/student`              |
| O'qituvchi                                     | email **yoki** login + maktab kodi | `/teacher`              |
| Admin                                          | email yoki login + kod             | `/admin`                |
| Tashkilot egasi (ro'yxatdan o'tgan o'qituvchi) | email yoki login + kod             | `/teacher` (+ `/admin`) |

- Yangi maktab: `/register` (o'qituvchi ro'yxatdan o'tadi va tashkilot egasi bo'ladi).
- Demo (seed bilan): maktab kodi `demo-maktab`, login `demo.teacher` yoki `student01`, parol `Demo2026!`.
- 5 ta noto'g'ri paroldan keyin hisob 15 daqiqaga bloklanadi; o'qituvchi parolni tiklasa blok yechiladi.

## Dizayn tizimi

- Rang tokenlari: `app/globals.css` (Primary Navy, Secondary Sky, Green, Orange, Red; light va dark).
- WCAG AA kontrast tekshiruvi: `npm run check:contrast`.
- Mavzu: yuqori paneldagi tugma (yorug' → qorong'i → tizim), tanlov cookie'da saqlanadi.
- Komponentlar: `components/ui/*` (button, card, badge, table, skeleton, alert, input), `components/stat-card.tsx`,
  `components/empty-state.tsx`, `components/layout/sidebar-nav.tsx` (desktop sidebar + mobil drawer).

## Tekshiruvlar

```powershell
npm run typecheck    # TypeScript (strict)
npm run lint         # ESLint (0 ta ogohlantirish)
npm run test         # Vitest unit testlar
npm run build        # production build
npm run format       # Prettier bilan formatlash

# E2E (bir marta brauzer o'rnatiladi). .env.local va bazadagi migratsiyalar kerak.
# Testlar o'zi vaqtinchalik tashkilot/foydalanuvchilar yaratadi va oxirida o'chiradi.
npx playwright install chromium
npm run test:e2e
```

Hammasi birdan: `npm run check`.

Qo'shimcha (10-bosqich):

```powershell
npm run build:verify   # build + client bundle'da maxfiy kalit yo'qligi
npm run test:load      # yuk testi: 100 o'quvchi bir vaqtda (docs/load-test.md)
bash scripts/sql-tests.sh   # SQL testlari toza PostgreSQL'da (docs/ci.md)
```

GitHub'da har push va PR'da shularning hammasi avtomatik ishlaydi (CI) — sozlash: `docs/ci.md`.
Xavfsizlik: `docs/security.md`. Monitoring, loglar, Sentry va production'dan oldingi ro'yxat: `docs/operations.md`.
Demo maktabni o'chirish (production'dan oldin shart): `supabase/seed/remove_demo.sql`.

## Loyiha tuzilmasi

```
app/                 sahifalar va API marshrutlari
components/ui/       shadcn/ui komponentlari
features/<modul>/    biznes modullari (components, server, actions, schemas)
lib/
  actions/           defineAction / withAuth — barcha mutatsiyalar uchun wrapper
  auth/              sessiya va rollar
  env/               muhit o'zgaruvchilari validatsiyasi (Zod)
  rate-limit/        xotira / Upstash limiter
  supabase/          server, brauzer, admin (service role) klientlari
  crypto-random.ts   kriptografik tasodifiy (variant generatsiyasi uchun)
  i18n.ts, time.ts   o'zbek matnlari, Asia/Tashkent vaqti
messages/uz.ts       barcha UI matnlari
supabase/
  migrations/        SQL + RLS
  tests/             pgTAP testlari
docs/                arxitektura va ADR
e2e/                 Playwright testlari
```

## Server Action yozish

```ts
"use server";
import { z } from "zod";

import { ActionError, defineAction } from "@/lib/actions/define-action";

export const renameClass = defineAction({
  name: "class.rename",
  roles: ["admin", "teacher"],
  input: z.object({ id: z.uuid(), name: z.string().trim().min(1).max(100) }),
  rateLimit: { limit: 30, windowMs: 60_000 },
  handler: async ({ input, user }) => {
    // biznes qoida: masalan, o'qituvchi faqat o'z sinfini o'zgartiradi
    // if (!owns) throw new ActionError("FORBIDDEN");
    return { id: input.id };
  },
  audit: { entityType: "class", entityId: (_input, out) => out.id },
});
```

> **Tartib muhim:** `handler`ni `audit`dan oldin yozing. Aks holda TypeScript `out`
> tipini aniqlay olmaydi (`'out' is of type 'unknown'`).

Natija: `{ ok: true, data }` yoki `{ ok: false, error: { code, message, fieldErrors? } }`.

## Deploy (Vercel)

1. Repozitoriyni GitHub'ga yuklang, Vercel'da **Import Project**.
2. Environment Variables: `.env.example` dagi barcha o'zgaruvchilar (`SUPABASE_SERVICE_ROLE_KEY`
   faqat **Production/Preview** server muhitida, hech qachon `NEXT_PUBLIC_` bilan emas).
3. Deploy.
