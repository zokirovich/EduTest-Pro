# Xavfsizlik: tahdidlar modeli

Bu hujjat EduTest Pro'ga qarshi asosiy hujumlarni, ularga qarshi qo'llangan chorani va chorani
tekshiradigan testni bir joyda jamlaydi. Har qator kod va testlardagi haqiqiy holatga asoslangan.

**Holat belgilari:**

- ✅ — chora bor va avtomatik test bilan tekshirilgan;
- ⚠️ — chora bor, lekin testi yo'q yoki zaif joyi bor (pastda "Ochiq masalalar"da);
- ❌ — chora yo'q, 10-bosqichda qilinadi.

**Testlar qayerda:**

| Qisqartma | Fayl                                          | Qanday ishga tushadi  |
| --------- | --------------------------------------------- | --------------------- |
| SQL-RLS   | `supabase/tests/rls_test.sql` (225 tekshiruv) | Supabase SQL Editor   |
| SQL-EXAM  | `supabase/tests/exam_taking_test.sql`         | Supabase SQL Editor   |
| SQL-GRADE | `supabase/tests/grading_test.sql`             | Supabase SQL Editor   |
| SQL-RES   | `supabase/tests/results_test.sql`             | Supabase SQL Editor   |
| SQL-GEN   | `supabase/tests/generator_test.sql`           | Supabase SQL Editor   |
| UNIT      | `*.test.ts` (Vitest)                          | `npm run test`        |
| E2E       | `e2e/*.spec.ts` (Playwright)                  | `npx playwright test` |

## Himoya qatlamlari

So'rov ilovaga kirgandan bazagacha bir necha mustaqil qatlamdan o'tadi. Bitta qatlam xato qilsa,
keyingisi baribir to'xtatadi:

1. **Middleware** — CSP nonce, xavfsizlik headerlari, sessiyasiz foydalanuvchini `/login` ga yo'naltirish.
2. **Sahifa/layout guard** (`lib/auth/guard.ts`) — rol bazadagi `organization_members` dan olinadi, JWT'ga ishonilmaydi.
3. **Mutatsiya quvuri** (`lib/actions/create-define-action.ts`) — sessiya → rol → rate limit → Zod → biznes qoida → audit.
4. **Postgres RLS** — barcha `public` jadvallarda yoqilgan, default deny; `anon` rolida hech qanday huquq yo'q.
5. **SECURITY DEFINER funksiyalar** — o'quvchi va o'qituvchi faqat shu funksiyalar orqali yozadi; har biri egalikni o'zi tekshiradi.

## Tahdidlar jadvali

### 1. To'g'ri javobni o'g'irlash

| Hujum                                                                | Chora                                                                                                                             | Test                                                                                                                 | Holat |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ----- |
| O'quvchi `question_answer_keys` jadvalini to'g'ridan-to'g'ri o'qiydi | Kalitlar alohida jadvalda; o'quvchi uchun RLS policy yo'q (default deny)                                                          | SQL-RLS: "anon: question_answer_keys o'qiy olmaydi", "student: questions o'qiy olmaydi"                              | ✅    |
| Imtihon paytida HTML, RSC, API yoki JS bundle'dan kalitni topish     | Imtihon holati `attempt_state` funksiyasidan keladi va unda `correct_option_id` yo'q; savollar snapshot'ida ham kalit saqlanmaydi | E2E `exam-taking`: "tarmoq javoblarida to'g'ri javob yo'q (HTML, RSC, API, JS)"; SQL-EXAM                            | ✅    |
| Snapshot'ga kalit yozib qo'yish                                      | Bazadagi invariant — snapshot'ga to'g'ri javob yozib bo'lmaydi                                                                    | SQL-RLS: "invariant: snapshot'ga to'g'ri javob yozib bo'lmaydi"                                                      | ✅    |
| Natija sozlamasi "ko'rsatilmaydi" bo'lsa ham tahlilni ochish         | Natija ko'rinishi `exams.show_results` (`never`, `after_submit`, `after_end`) bo'yicha serverda hal qilinadi                      | SQL-RLS: "natija: "never" — student to'g'ri/noto'g'ri javobni ko'rmaydi"; E2E `grading`: "natija ko'rsatilmaydi ..." | ✅    |
| Import qilingan faylda yoki audit logda kalit sizib chiqishi         | Audit metadata'ga kalit yozilmaydi                                                                                                | E2E `questions`: "o'quvchi banklarni ocha olmaydi; amallar audit logda (to'g'ri javobsiz)"                           | ✅    |

### 2. Boshqa o'quvchi yoki o'qituvchi ma'lumotini o'qish

| Hujum                                                                    | Chora                                                                                                                      | Test                                                                                                                 | Holat |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ----- |
| O'quvchi boshqa o'quvchining urinishini o'qiydi                          | RLS: urinishni faqat egasi va imtihon egasi ko'radi                                                                        | SQL-RLS: "student: boshqa o'quvchi urinishini o'qiy OLMAYDI", "student: boshqaning natijasini ko'rmaydi"             | ✅    |
| O'qituvchi boshqa o'qituvchining natijalarini ko'radi                    | `teacher_results`, `teacher_attempt_detail` ichida `can_manage_exam` tekshiruvi                                            | SQL-RES (ruxsatlar bo'limi); SQL-RLS: "teacher: faqat o'z imtihoni urinishlari"                                      | ✅    |
| Boshqa tashkilot ma'lumotini o'qish                                      | Har policy va funksiya `organization_id` bo'yicha cheklangan                                                               | SQL-RLS: "sinf: boshqa tashkilot o'qituvchisi rahbar bo'la olmaydi", "fan: boshqa tashkilotga fan qo'sha olmaydi"    | ✅    |
| Kirmagan foydalanuvchi API'dan o'qiydi                                   | `anon` rolida `public` jadvallarga huquq yo'q; private funksiyalar yopiq                                                   | SQL-RLS: "tuzilma: anon'da public jadvallarga hech qanday huquq yo'q", "anon: private funksiyalarni chaqira olmaydi" | ✅    |
| O'quvchi audit logni o'qiydi                                             | `audit_logs` faqat admin/egaga ko'rinadi                                                                                   | SQL-RLS: "student: audit_logs o'qiy olmaydi", "teacher: audit_logs o'qiy olmaydi"                                    | ✅    |
| O'qituvchi boshqa o'qituvchi yoki o'quvchining audit yozuvlarini o'qiydi | `audit_logs` RLS bilan yopiq; o'qituvchi faqat `teacher_audit_log` orqali o'ziga tegishli yozuvlarni ko'radi, IP manzilsiz | `supabase/tests/audit_test.sql` (25); E2E `audit`                                                                    | ✅    |

### 3. Ballni soxtalashtirish

| Hujum                                                | Chora                                                                                                            | Test                                                                                                      | Holat |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ----- |
| Mijoz so'rovga `score`, `isCorrect` qo'shib yuboradi | Zod sxemalari `z.strictObject` — ortiqcha maydon bo'lsa 400; ball faqat `grade_attempt` funksiyasida hisoblanadi | E2E `grading`: "mijoz soxta ball yuborsa 400 ..."; UNIT `grading-guard.test.ts`                           | ✅    |
| O'quvchi natija yozuvini o'zi yaratadi               | `exam_results` ga yozish huquqi faqat definer funksiyada; o'quvchi `grade_attempt` ni chaqira olmaydi            | SQL-RLS: "student: natija yarata olmaydi"                                                                 | ✅    |
| Topshirilgandan keyin javobni o'zgartirish           | Yopilgan urinishda javob o'zgarmaydi (invariant)                                                                 | SQL-RLS: "invariant: yopilgan urinish javobini o'zgartirib bo'lmaydi"; E2E `exam-taking`: "yakunlash ..." | ✅    |
| Qayta topshirib ballni o'zgartirish                  | `grade_attempt` idempotent: natija bir marta yoziladi                                                            | E2E `grading`: "... qayta topshirish natijani o'zgartirmaydi"; SQL-GRADE                                  | ✅    |
| Boshqa savolning variantini javob qilib yuborish     | Variant shu urinish savoliga tegishli ekani serverda tekshiriladi                                                | SQL-RLS: "invariant: boshqa savol varianti kalit bo'la olmaydi"; SQL-EXAM                                 | ✅    |

### 4. Vaqtni aldash

| Hujum                                                 | Chora                                                                                                          | Test                                                                                                       | Holat |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ----- |
| Brauzer soatini o'zgartirish yoki taymerni to'xtatish | Deadline bazada (`exam_attempts.deadline_at`); qolgan vaqt server soatidan hisoblanadi                         | E2E `exam-taking`: "vaqt tugashi: server deadline'ida avtomatik topshiriladi, kechikkan javob rad etiladi" | ✅    |
| Vaqt tugagach javob yuborish                          | `save_answer` deadline'dan keyin rad etadi; muddati o'tgan urinishlar `expire_overdue_attempts` bilan yopiladi | SQL-EXAM; SQL-GRADE                                                                                        | ✅    |
| Savolga sarflangan vaqtni oshirib yuborish            | Heartbeat'dagi qiymat urinish boshlanganidan beri o'tgan vaqt bilan cheklanadi, faqat oshishi mumkin           | SQL-RES (dwell cap va MAX tekshiruvi)                                                                      | ✅    |
| Bir vaqtda ikki qurilmadan ishlash                    | Sessiya tokeni; ikkinchi qurilmada ogohlantirish va anti-cheat qaydi                                           | E2E `exam-taking`: "ikki qurilma ogohlantirishi va anti-cheat qaydi"                                       | ✅    |

### 5. IDOR (URL'dagi id ni almashtirish)

| Hujum                                                                                                                                | Chora                                                                                                 | Test                                                                                                                                       | Holat |
| ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ----- |
| `/student/exams/<boshqa id>`                                                                                                         | Imtihon faqat o'quvchiga tayinlangan bo'lsa ochiladi, aks holda 404                                   | E2E `dashboard`: "boshqa imtihon ID'si bilan sahifa ochilmaydi (404)"                                                                      | ✅    |
| `/student/attempts/<boshqa urinish>`                                                                                                 | `attempt_state` egalikni tekshiradi                                                                   | E2E `exam-taking`: "begona urinish va o'qituvchi: imtihon oynasi ochilmaydi"                                                               | ✅    |
| `/teacher/results/<boshqa o'qituvchi urinishi>`                                                                                      | `teacher_attempt_detail` → `can_manage_exam`, topilmasa 404                                           | SQL-RES                                                                                                                                    | ✅    |
| `/teacher/banks/<id>` (+ tahrir, import, savol), `/teacher/exams/<id>` (+ tahlil), `/teacher/results/<id>`, `/teacher/students/<id>` | Har sahifa ma'lumotni RLS yoki `can_manage_*` orqali oladi; begona yozuv bo'sh qaytadi → `notFound()` | E2E `security`: "IDOR: begona o'qituvchi URL'dagi id bilan sahifalarni ocha olmaydi (egasi ochadi)" — 8 ta URL, har biri avval egasi bilan | ✅    |
| Eksportda begona imtihon id sini berish                                                                                              | `teacher_results` faqat `can_manage_exam` bo'lgan natijalarni qaytaradi                               | E2E `security`: "IDOR: eksport begona imtihon natijasini bermaydi"                                                                         | ✅    |

### 6. Parol terish (brute-force)

| Hujum                                | Chora                                                                                                              | Test                                                                                                             | Holat |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- | ----- |
| Bitta hisobga ko'p parol urinishi    | 5 ta xato → hisob 15 daqiqaga bloklanadi (`auth_throttle`, Postgres'da — bir nechta server uchun ham ishlaydi)     | E2E `auth`: "5 ta noto'g'ri paroldan keyin hisob bloklanadi (to'g'ri parol ham o'tmaydi)"; SQL-RLS ("auth: ...") | ✅    |
| Bitta IP'dan ko'p hisoblarga urinish | IP kaliti bo'yicha ham blok; IP faqat ishonchli manbadan olinadi (`lib/http/client-ip.ts`)                         | SQL-RLS: "auth: blok holati ko'rinadi (login yoki IP kaliti bo'yicha)"; UNIT `client-ip.test.ts`                 | ✅    |
| Zaif parol                           | Kamida 8 belgi, harf va raqam, bo'sh joysiz, login yoki tashkilot nomisiz; birinchi kirishda almashtirish majburiy | UNIT `auth-logic.test.ts`; E2E `auth`: "yangi o'quvchi parolni almashtirishga majbur"                            | ✅    |
| Mavjud loginlarni aniqlash           | Xato xabari bir xil: "Login yoki parol noto'g'ri"                                                                  | SQL-RLS: "auth: noma'lum login uchun null"                                                                       | ✅    |

### 7. Fayl orqali hujum

| Hujum                                                   | Chora                                                                                                         | Test                                                                                                                                | Holat |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `.exe` ni `.docx` deb yuklash                           | Kengaytma → MIME → hajm → haqiqiy mazmun (magic bytes) tekshiruvi (`features/questions/import/file-check.ts`) | E2E `questions`: "... soxta fayl rad etiladi"; UNIT `files.test.ts`                                                                 | ✅    |
| Juda katta fayl                                         | Savollar: 10 MB (Storage bucket va serverda); o'quvchilar: 1 MB; Server Action tanasi 2 MB                    | UNIT `files.test.ts`                                                                                                                | ✅    |
| "Zip bomb" (XLSX/DOCX ochilganda ulkan hajm)            | Ochilgan hajm 20 MB bilan cheklangan (`lib/spreadsheet/xlsx.ts`); savollar ≤ 1000, o'quvchilar ≤ 500 qator    | UNIT `spreadsheet.test.ts`                                                                                                          | ✅    |
| Storage'dagi faylni boshqa foydalanuvchi o'qishi        | Bucket yopiq (`public = false`), `storage.objects` uchun policy yo'q — faqat server imzolangan URL beradi     | SQL-RLS (bucket yopiq va 10 MB chegarasi tekshiriladi)                                                                              | ✅    |
| Eksport faylida formula (`=HYPERLINK(...)`) bajarilishi | `=`, `+`, `-`, `@`, TAB yoki CR bilan boshlanadigan qiymatga `'` qo'shiladi (`lib/spreadsheet/sanitize.ts`)   | E2E `results`: "eksport: ... formula-injection himoyalangan"; E2E `roster`: "eksport: CSV va Excel ..."; UNIT `spreadsheet.test.ts` | ✅    |

### 8. XSS

| Hujum                                                                                                           | Chora                                                                                                                                                                                                  | Test                                                                                                                                                                           | Holat |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- |
| Savol, variant yoki izoh matniga `<script>`, `<img onerror>`, `<svg onload>`, `<iframe src=javascript:>` yozish | Matn React orqali oddiy matn sifatida chiqadi (HTML emas); `dangerouslySetInnerHTML` loyihada faqat bitta joyda — o'zimizning mavzu skriptida; CSP inline skript va hodisa atributlarini ham bloklaydi | E2E `security`: o'qituvchi bank sahifasi, o'quvchi imtihon oynasi va natija sahifasi, o'qituvchining batafsil natijasi — element chizilmagani va JS bajarilmagani tekshiriladi | ✅    |
| Begona skript yuklash yoki inline skript                                                                        | CSP: har so'rovga yangi nonce, `script-src 'self' 'nonce-…' 'strict-dynamic'`, `unsafe-inline` yo'q; `object-src 'none'`, `frame-ancestors 'none'`                                                     | UNIT `csp.test.ts`; E2E `auth`: "CSP va boshqa xavfsizlik headerlari"                                                                                                          | ✅    |
| Saytni boshqa sahifa ichiga joylash (clickjacking)                                                              | `X-Frame-Options: DENY` va `frame-ancestors 'none'`                                                                                                                                                    | E2E `home`: "xavfsizlik headerlari o'rnatilgan"                                                                                                                                | ✅    |
| Sessiya cookie'sini JS orqali o'g'irlash                                                                        | Cookie `httpOnly`, `SameSite=Lax`, production'da `Secure`                                                                                                                                              | E2E `auth`: "sessiya cookie'si httpOnly va SameSite=Lax"                                                                                                                       | ✅    |

### 9. CSRF

| Hujum                                        | Chora                                                                                                                               | Test                                      | Holat |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | ----- |
| Boshqa saytdan Server Action chaqirish       | Next.js Server Action'lari `Origin` ni `Host` bilan solishtiradi                                                                    | Next.js ichki himoyasi; alohida test yo'q | ✅    |
| Boshqa saytdan `/api/attempts/...` ga so'rov | `isSameOriginJson`: faqat `application/json`, `Sec-Fetch-Site` va `Origin` o'z saytimiz bo'lishi shart (`lib/http/action-route.ts`) | UNIT `action-route.test.ts`               | ✅    |
| Boshqa saytdagi forma orqali POST            | Cookie `SameSite=Lax`; CSP `form-action 'self'`                                                                                     | E2E `auth`: cookie va CSP testlari        | ✅    |
| GET so'rovi orqali o'zgarish qilish          | GET marshrutlar (eksport, health) faqat o'qiydi                                                                                     | Kod ko'rib chiqildi                       | ✅    |

### 10. Rate limitni chetlab o'tish

| Hujum                                               | Chora                                                                                                                                                                   | Test                                               | Holat  |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ------ |
| Har mutatsiyani ko'p marta chaqirish                | Har amalga alohida limit (`defineAction` → `rateLimit`); kirgan foydalanuvchi uchun kalit — foydalanuvchi id                                                            | UNIT `rate-limit.test.ts`, `define-action.test.ts` | ✅     |
| Vercel'da so'rovlar turli serverlarga tushishi      | Upstash Redis sozlansa — umumiy hisoblagich; sozlanmasa har server o'z xotirasida sanaydi                                                                               | UNIT `rate-limit.test.ts` (Fallback)               | ⚠️ (C) |
| `X-Forwarded-For` ni soxtalashtirib IP almashtirish | Vercel'da `x-real-ip` (Vercel o'zi qo'yadi), boshqa hostingda `TRUSTED_IP_HEADER`; IP bo'lmagan qiymat rad etiladi; production'da ishonchsiz manba bo'lsa ogohlantirish | UNIT `client-ip.test.ts`, `schema.test.ts`         | ✅     |

### 11. Maxfiy kalitlar va barqarorlik

| Xavf                                                         | Chora                                                                                                                                                                                                                                                                                                                              | Test                                                                                                          | Holat  |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------ |
| Service role kalit brauzerga tushishi                        | Kalit faqat `lib/supabase/admin.ts` da (`server-only`); env sxemasi `NEXT_PUBLIC_*` da shu qiymat bo'lsa ishga tushmaydi; build'dan keyin `npm run check:secrets` (`scripts/check-bundle-secrets.mjs`) `.next/static` va oldindan tayyorlangan HTML/RSC'da kalit qiymatini, `service_role` JWT va `sb_secret_` kalitlarni qidiradi | UNIT `schema.test.ts`; E2E `home`: "health endpoint ... maxfiy kalit oshkor qilmaydi"; `npm run build:verify` | ✅     |
| Ma'lum demo parol (`Demo2026!`) production'da qolishi        | Seed faqat qo'lda ishga tushiriladi, faylda ogohlantirish bor                                                                                                                                                                                                                                                                      | —                                                                                                             | ❌ (E) |
| Internet bir lahza uzilsa foydalanuvchi `/login` ga otilishi | Hozir Supabase'ga ulanish xatosi "kirmagan" deb hisoblanadi                                                                                                                                                                                                                                                                        | —                                                                                                             | ❌ (F) |

## Ochiq masalalar (10-bosqichda tuzatiladi)

Tuzatilgan: **A** (IP manbasi), **B** (XSS testi), **D** (build'da kalit qidirish), IDOR uchun barcha sahifalarni qamrab olgan E2E test va o'qituvchi uchun filtrli audit sahifasi.

| #   | Muammo                                                                                                                                                                                                        | Reja                                                                                                         | Band |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ---- |
| C   | Upstash sozlanmasa Vercel'da rate limit har serverda alohida                                                                                                                                                  | Production'da Upstash'ni majburiy qilish (env tekshiruvi)                                                    | 6    |
| E   | Demo maktab ma'lum parol bilan                                                                                                                                                                                | Production'da demo tashkilot bo'lsa health-check ogohlantiradi; o'chirish skripti                            | 6    |
| F   | Tarmoq xatosida sessiya yo'qolgandek ko'rinadi. **Kirish va parol almashtirishda tuzatildi:** tarmoq xatosi endi xato parol sanalmaydi va hisobni bloklamaydi (`lib/auth/sign-in.ts`, UNIT `sign-in.test.ts`) | Sahifalarda ham "kirmagan" va "server bilan aloqa yo'q" holatlarini ajratish; aloqa yo'qligida xato sahifasi | 6    |
| —   | `style-src 'unsafe-inline'` (Next.js va Tailwind inline style'lari uchun)                                                                                                                                     | Qabul qilingan xavf: skript emas, faqat style                                                                | —    |

## Hisobot berish

Zaiflik topsangiz, uni ochiq GitHub issue'da emas, loyiha egasiga shaxsan xabar qiling.
