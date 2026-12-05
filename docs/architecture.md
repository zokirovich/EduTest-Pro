# EduTest Pro — arxitektura

## 1. Maqsad

Maktab va o'quv markazlari uchun online test imtihon platformasi: o'qituvchi savollar bankini
yuklaydi, har bir o'quvchi uchun kriptografik tasodifiy variant generatsiya qilinadi, vaqt va
baholash serverda nazorat qilinadi, natijalar kabinetga tushadi.

## 2. Rollar

| Rol       | Imkoniyatlar                                                                     |
| --------- | -------------------------------------------------------------------------------- |
| `admin`   | Foydalanuvchilar, sinflar, sozlamalar, audit jurnali                             |
| `teacher` | Savollar banki, import, imtihon yaratish, natijalar va analitika                 |
| `student` | Tayinlangan imtihonni topshirish, o'z natijalarini ko'rish (topshirgandan keyin) |

Rol faqat `public.profiles.role` dan olinadi — JWT yoki mijoz yuborgan qiymatga ishonilmaydi.

## 3. Qatlamlar

```
app/                  Marshrutlar: sahifalar, layoutlar, route handlerlar (ingichka qatlam)
  └─ features/<modul>/  Biznes modullari: components/, server/, actions.ts, schemas.ts
        └─ lib/           Umumiy infratuzilma: supabase klientlari, auth, defineAction,
                          rate-limit, crypto-random, env, i18n, time, utils
              └─ supabase/  Migratsiyalar (SQL + RLS), pgTAP testlar
```

Qoidalar:

- `app/` faqat `features/` va `lib/` ni chaqiradi; biznes logika `features/*/server/` da.
- `features/A` boshqa `features/B` ning faqat `index.ts` sini import qiladi.
- `server/` papkalari va `lib/supabase/admin.ts` `import "server-only"` bilan himoyalangan.
- Har bir mutatsiya `defineAction` orqali: **sessiya → rol → rate limit → Zod → biznes qoida → audit**.

## 4. Modullar

| Modul            | Asosiy jadvallar (reja)                           | Bosqich |
| ---------------- | ------------------------------------------------- | ------- |
| `auth`           | `auth.users`, `profiles`                          | 1       |
| `users`          | `profiles`                                        | 2       |
| `classes`        | `classes`, `class_members`                        | 2       |
| `question-banks` | `question_banks`, `questions`, `question_options` | 3       |
| `import`         | `import_jobs` + Storage bucket                    | 3       |
| `exams`          | `exams`, `exam_assignments`                       | 4       |
| `generator`      | `attempt_questions` (variant snapshot)            | 4       |
| `attempts`       | `attempts`, `attempt_answers`                     | 5       |
| `grading`        | `attempts.score`, `attempt_answers.is_correct`    | 6       |
| `results`        | view'lar: o'quvchi/o'qituvchi natijalari          | 7       |
| `analytics`      | agregat view/funksiyalar                          | 7       |
| `audit`          | `audit_logs` ✅                                   | 0       |
| `settings`       | `settings`                                        | 8       |

## 5. Ma'lumot oqimi

```mermaid
flowchart LR
  subgraph Brauzer
    UI[React UI<br/>shadcn/ui + RHF + Zod]
  end

  subgraph Vercel["Next.js (Vercel)"]
    MW[middleware.ts<br/>sessiyani yangilash]
    RSC[Server Components<br/>o'qish]
    SA[Server Actions<br/>defineAction]
    RH[Route Handlers<br/>/api/*]
  end

  subgraph Supabase
    AUTH[(Auth)]
    DB[(Postgres + RLS)]
    ST[(Storage)]
    EF[Edge Functions]
  end

  UI -- so'rov + cookie --> MW --> RSC
  UI -- form/mutatsiya --> SA
  RSC -- anon kalit + JWT<br/>RLS amal qiladi --> DB
  SA -- 1. sessiya --> AUTH
  SA -- 2. rol (profiles) --> DB
  SA -- 3-5. Zod + biznes qoida<br/>service role --> DB
  SA -- 6. audit_logs --> DB
  SA --> ST
  RH --> DB
  EF -. fon vazifalar .-> DB
```

### Imtihon topshirish oqimi (keyingi bosqichlar uchun asos)

```mermaid
sequenceDiagram
  autonumber
  actor S as O'quvchi
  participant A as Server Action
  participant DB as Postgres
  S->>A: startAttempt(examId)
  A->>DB: tayinlanganmi? oyna ochiqmi? (RLS + tekshiruv)
  A->>DB: variant generatsiya (crypto) + deadline = now() + davomiylik
  A-->>S: savollar (to'g'ri javobsiz!) + deadline
  loop har javob
    S->>A: saveAnswer(attemptId, questionId, optionId)
    A->>DB: now() < deadline ? saqlash (idempotent upsert)
  end
  S->>A: submitAttempt(attemptId)
  A->>DB: serverda baholash, status=submitted
  A-->>S: natija (sozlamaga qarab)
```

## 6. Xavfsizlik invariantlari

1. To'g'ri javoblar o'quvchiga topshirishgacha hech qanday yo'l bilan yetmaydi: alohida
   jadval/ustun, o'quvchi uchun RLS yo'q, savollar faqat server tomonidan tanlangan ustunlar bilan qaytariladi.
2. Ball va natija faqat serverda hisoblanadi.
3. Deadline serverda saqlanadi; javob saqlashda `now() < deadline` bazada tekshiriladi.
4. `SUPABASE_SERVICE_ROLE_KEY` faqat serverda; env validatsiyasi NEXT*PUBLIC*\* ga sizib chiqishini to'xtatadi.
5. Barcha jadvallarda RLS `ENABLE` + `FORCE`, default deny; pgTAP testlari bilan tekshiriladi.
6. Yozish amallari idempotent (upsert, unique cheklovlar, `request_id`).
7. `audit_logs` o'zgarmas (UPDATE/DELETE trigger bilan taqiqlangan).

## 7. Vaqt va til

- Bazada vaqt `timestamptz` (UTC); UI'da `Asia/Tashkent` (`lib/time.ts`).
- Barcha matnlar `messages/uz.ts` da (o'zbek, lotin).
