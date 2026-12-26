# CI: avtomatik tekshiruvlar

Fayl: `.github/workflows/ci.yml`. Har `main` ga push va har pull request'da GitHub uchta job'ni
ishga tushiradi:

| Job                               | Nima qiladi                                                                                                                          | Taxminiy vaqt |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------- |
| `typecheck · lint · test · build` | `tsc`, ESLint (ogohlantirishsiz), Vitest unit testlari, production build va client bundle'da maxfiy kalit yo'qligi (`check:secrets`) | 4–6 daqiqa    |
| `SQL (RLS) testlari`              | Toza PostgreSQL 16 ga barcha migratsiyalar, keyin `supabase/tests/*_test.sql` (RLS, generator, imtihon, baholash, natijalar, audit)  | 1–2 daqiqa    |
| `E2E (Playwright)`                | Birinchi ikkisi yashil bo'lsa: Next.js + haqiqiy test Supabase loyihasida barcha brauzer testlari                                    | 20–40 daqiqa  |

Bitta job qizil bo'lsa ham commit/PR yonida ❌ chiqadi; quyidagi qoida bilan bunday PR `main` ga
merge qilinmaydi.

SQL testlarini kompyuterda ham shu usulda ishga tushirish mumkin (PostgreSQL o'rnatilgan bo'lsa):

```bash
PGHOST=localhost PGUSER=postgres PGPASSWORD=<parol> bash scripts/sql-tests.sh
```

Skript `edutest_ci` bazasini o'chirib qayta yaratadi — uni hech qachon haqiqiy bazaga qaratmang.

## 1. E2E uchun GitHub Secrets

E2E testlar haqiqiy Supabase'da foydalanuvchi va ma'lumot yaratib, oxirida o'chiradi. Buning uchun
kalitlar GitHub'da shifrlangan holda saqlanadi (kodda va loglarda ko'rinmaydi).

Tavsiya: E2E uchun **alohida bepul Supabase loyihasi** (`edutest-ci`) yarating va unga barcha
migratsiyalarni qo'llang — shunda testlar haqiqiy maktab ma'lumotlari turgan bazaga tegmaydi.

GitHub → repo → **Settings → Secrets and variables → Actions → New repository secret**:

| Nomi                            | Qiymati (Supabase → Project Settings → API)     |
| ------------------------------- | ----------------------------------------------- |
| `E2E_SUPABASE_URL`              | Project URL                                     |
| `E2E_SUPABASE_ANON_KEY`         | `anon` (public) kalit                           |
| `E2E_SUPABASE_SERVICE_ROLE_KEY` | `service_role` kalit — faqat shu yerga yoziladi |

Sirlar qo'shilmaguncha E2E job "GitHub Secrets'da yo'q" xabari bilan qizil bo'ladi.

## 2. "Yashil bo'lmasa merge yo'q" qoidasi

GitHub → repo → **Settings → Rules → Rulesets → New ruleset → New branch ruleset**:

1. Ruleset name: `main himoyasi`, Enforcement status: **Active**.
2. Target branches → **Add target → Include default branch** (`main`).
3. Belgilang:
   - **Require a pull request before merging**;
   - **Require status checks to pass** → **Add checks**: `typecheck · lint · test · build`,
     `SQL (RLS) testlari`, `E2E (Playwright)` (ro'yxatda chiqishi uchun CI kamida bir marta ishlagan
     bo'lishi kerak);
   - **Block force pushes**.
4. **Create**.

Shundan keyin `main` ga to'g'ridan-to'g'ri push qilinmaydi — ish alohida branch'da qilinadi:

```bash
git switch -c 10-bosqich-ci        # yangi branch
git add -A && git commit -m "..."
git push -u origin 10-bosqich-ci   # GitHub'da "Compare & pull request" → PR ochiladi
```

PR sahifasida uchala tekshiruv yashil bo'lgach **Merge** tugmasi faollashadi.

Eslatma: GitHub'ning bepul tarifida bu qoida **public** repolarda ishlaydi; **private** repoda
Rulesets uchun GitHub Pro (yoki Team) kerak. Private repoda qoida bo'lmasa ham CI ishlayveradi —
faqat qizil holatda merge'ni o'zingiz to'xtatasiz.
