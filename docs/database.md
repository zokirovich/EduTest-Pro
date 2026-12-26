# Ma'lumotlar bazasi

Migratsiyalar: `supabase/migrations/` · Seed (demo): `supabase/seed/seed.sql` · RLS testlari: `supabase/tests/rls_test.sql`

## ER diagramma

```mermaid
erDiagram
  organizations ||--o{ profiles : "a'zo"
  organizations ||--o{ organization_members : ""
  profiles ||--o{ organization_members : "rol"
  organizations ||--o{ subjects : ""
  organizations ||--o{ classes : ""
  profiles ||--o{ classes : "sinf rahbari"
  classes ||--o{ class_students : ""
  profiles ||--o{ class_students : "o'quvchi"
  organizations ||--o{ question_banks : ""
  profiles ||--o{ question_banks : "egasi"
  subjects ||--o{ question_banks : ""
  question_banks ||--o{ questions : ""
  questions ||--|{ question_options : "variantlar"
  questions ||--|| question_answer_keys : "to'g'ri javob"
  question_options ||--o{ question_answer_keys : ""
  question_banks ||--o{ import_jobs : ""
  import_jobs ||--o{ import_job_items : ""
  import_job_items }o--o| questions : "natija"
  question_banks ||--o{ exams : "manba"
  subjects ||--o{ exams : ""
  exams ||--o{ exam_assignments : ""
  classes ||--o{ exam_assignments : ""
  profiles ||--o{ exam_assignments : ""
  exams ||--o{ exam_attempts : ""
  profiles ||--o{ exam_attempts : "o'quvchi"
  exam_attempts ||--|{ attempt_questions : "snapshot"
  questions ||--o{ attempt_questions : ""
  attempt_questions ||--o| student_answers : "javob"
  exam_attempts ||--o| exam_results : "natija"
  profiles ||--o{ notifications : ""
  organizations ||--o{ audit_logs : ""

  organizations {
    uuid id PK
    text slug UK
    text timezone
    timestamptz deleted_at
  }
  profiles {
    uuid id PK "auth.users.id"
    uuid organization_id FK
    text login "tashkilot ichida noyob"
    bool is_active
    bool must_change_password
  }
  organization_members {
    uuid id PK
    uuid organization_id FK
    uuid user_id FK
    user_role role
  }
  question_answer_keys {
    uuid id PK
    uuid question_id UK
    uuid correct_option_id FK
    text explanation
  }
  exams {
    uuid id PK
    exam_status status
    int duration_minutes
    timestamptz start_at
    timestamptz end_at
    int question_count
    int max_attempts
  }
  exam_attempts {
    uuid id PK
    uuid exam_id FK
    uuid student_id FK
    int attempt_no
    attempt_status status
    timestamptz deadline_at
  }
  attempt_questions {
    uuid id PK
    uuid attempt_id FK
    uuid question_id FK
    int position
    numeric points
    jsonb snapshot
  }
  student_answers {
    uuid id PK
    uuid attempt_question_id UK
    uuid selected_option_id
    bool is_correct
    numeric awarded_points
  }
  exam_results {
    uuid id PK
    uuid attempt_id UK
    numeric score
    numeric max_score
    numeric percent
    int correct_count
    int wrong_count
    int unanswered_count
    int total_count
    int time_spent_seconds
    timestamptz submitted_at
    bool auto_submitted
    bool passed
  }
```

## Enumlar

| Enum                 | Qiymatlar                                               |
| -------------------- | ------------------------------------------------------- |
| `user_role`          | `owner`, `admin`, `teacher`, `student`                  |
| `exam_status`        | `draft`, `scheduled`, `active`, `completed`, `archived` |
| `attempt_status`     | `in_progress`, `submitted`, `expired`, `graded`         |
| `question_type`      | `mcq`, `true_false`                                     |
| `difficulty`         | `easy`, `medium`, `hard`                                |
| `import_status`      | `pending`, `processing`, `completed`, `failed`          |
| `import_item_status` | `pending`, `imported`, `failed`, `skipped`              |

## Jadvallar

Barcha jadvallarda: `id uuid PK default gen_random_uuid()`, `created_at`, `updated_at` (trigger
`private.set_updated_at`). Yumshoq o'chirish (`deleted_at`): organizations, profiles, subjects,
classes, question_banks, questions, exams.

| Jadval                 | Vazifasi                                                                          | Muhim cheklovlar                                                                                                                                 |
| ---------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `organizations`        | Maktab / o'quv markazi                                                            | `slug` noyob                                                                                                                                     |
| `profiles`             | Foydalanuvchi (auth.users bilan 1:1)                                              | `(organization_id, login)` noyob, login faqat kichik harf                                                                                        |
| `organization_members` | Tashkilotdagi **rol** (yagona manba)                                              | `(organization_id, user_id)` noyob                                                                                                               |
| `subjects`             | Fanlar                                                                            | nom tashkilot ichida noyob                                                                                                                       |
| `classes`              | Sinflar, `teacher_id` — sinf rahbari                                              | nom + o'quv yili tashkilot ichida noyob                                                                                                          |
| `class_students`       | Sinf ↔ o'quvchi                                                                   | `(class_id, student_id)` noyob                                                                                                                   |
| `question_banks`       | Savollar banki, `owner_id` — o'qituvchi                                           | fan bilan bir tashkilotda (kompozit FK)                                                                                                          |
| `questions`            | Savol matni, turi, qiyinligi, balli — **to'g'ri javobsiz**                        | `points >= 0`                                                                                                                                    |
| `question_options`     | Variantlar (tartib raqami bilan) — **to'g'rilik belgisi yo'q**                    | `(question_id, position)` noyob                                                                                                                  |
| `question_answer_keys` | **To'g'ri javob.** O'quvchi uchun policy yo'q                                     | to'g'ri variant aynan shu savolniki (kompozit FK)                                                                                                |
| `import_jobs`          | Word/Excel import vazifasi                                                        | bank bilan bir tashkilotda                                                                                                                       |
| `import_job_items`     | Import qatorlari va xatolari                                                      | `(job_id, row_no)` noyob                                                                                                                         |
| `exams`                | Imtihon sozlamalari                                                               | `duration_minutes > 0`, `end_at > start_at`, `max_attempts >= 1`, qoralama bo'lmasa oyna majburiy                                                |
| `exam_assignments`     | Imtihon → sinf yoki alohida o'quvchi                                              | aynan bittasi (`num_nonnulls = 1`), takrorlanmaydi                                                                                               |
| `exam_attempts`        | Urinish; `deadline_at` **serverda** belgilanadi                                   | `(exam_id, student_id, attempt_no)` noyob, `deadline_at > started_at`                                                                            |
| `attempt_questions`    | Urinish yaratilgandagi **snapshot** (matn, variantlar tartibi, ball) + asl ID'lar | `(attempt_id, position)`, `(attempt_id, question_id)` noyob; snapshot'da to'g'ri javob bo'lishi **CHECK bilan taqiqlangan**; o'zgarmas (trigger) |
| `student_answers`      | Har savolga bitta javob                                                           | `attempt_question_id` noyob; deadline/holat/variant trigger bilan tekshiriladi                                                                   |
| `exam_results`         | Baholash natijasi                                                                 | `attempt_id` noyob, `score <= max_score`, `percent 0..100`                                                                                       |
| `notifications`        | Bildirishnomalar                                                                  | foydalanuvchi faqat `read_at` ni o'zgartiradi                                                                                                    |
| `audit_logs`           | Audit jurnali                                                                     | **o'zgarmas** — UPDATE/DELETE trigger bilan taqiqlangan                                                                                          |

## Xavfsizlik modeli

**Rollar va huquqlar:**

| Kim               | Nima qila oladi                                                                                                                                                                |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `anon`            | Hech narsa (barcha jadvallardan `REVOKE ALL`)                                                                                                                                  |
| `student`         | O'qish: o'z profili, sinfi, tayinlangan (qoralama emas) imtihonlar, o'z urinishlari/savollari/javoblari/natijalari, bildirishnomalari. **Yozish: yo'q**                        |
| `teacher`         | O'z sinflari, banklari, imtihonlari va ularga tegishli urinishlar; o'z bankiga savol/variant/kalit yozish; o'z sinfiga o'quvchi qo'shish; o'z imtihonini o'z sinfiga tayinlash |
| `admin` / `owner` | O'z tashkilotidagi hamma narsani ko'radi; fan/sinf yaratadi; audit jurnalini o'qiydi                                                                                           |
| `service_role`    | Server (Next.js `defineAction`) — RLS'ni chetlab o'tadi, lekin **triggerlar va CHECK'lar amal qiladi**                                                                         |

**Baza darajasidagi kafolatlar (service_role uchun ham):**

1. Snapshot'da `correct_option_id`, `is_correct`, `explanation` kalitlari bo'lishi mumkin emas (CHECK).
2. Snapshot yaratilgandan keyin o'zgarmaydi (trigger).
3. Javob faqat `in_progress` urinishga va `now() <= deadline_at` bo'lganda yoziladi (trigger).
4. Tanlangan variant shu savol snapshot'ida bo'lishi shart (trigger).
5. Javob kaliti boshqa savolning variantiga ishora qila olmaydi (kompozit FK).
6. Audit jurnali o'zgarmas (trigger).

**Yordamchi funksiyalar** `private` sxemasida (PostgREST orqali RPC sifatida ochilmaydi), hammasi
`SECURITY DEFINER`, `STABLE`, `set search_path = ''`: `org_role`, `has_org_role`, `is_org_member`,
`is_org_admin`, `is_org_staff`, `can_manage_class`, `is_in_class`, `can_view_student`, `can_enroll`,
`can_manage_bank`, `can_manage_question`, `can_manage_exam`, `is_exam_assigned_to_me`,
`can_view_attempt`, `can_manage_import_job`.

## RPC

| Funksiya                                | Kim chaqiradi                                      | Vazifasi                                                                                                                                                                                                                                                         |
| --------------------------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `public.grade_attempt(attempt_id)`      | faqat `service_role`                               | Javoblarni kalit bilan solishtiradi, ballni snapshot'dagi qiymatdan oladi, `exam_results` yozadi. **Idempotent** (qayta chaqiruv mavjud natijani qaytaradi), `FOR UPDATE` qulf bilan. Tugamagan urinishni baholamaydi; muddati o'tganini `expired` deb baholaydi |
| `public.expire_overdue_attempts()`      | `service_role`, cron (`sync_exam_statuses` ichida) | Muddati o'tgan ochiq urinishlarni `expired` qilib darhol baholaydi (`FOR UPDATE SKIP LOCKED`)                                                                                                                                                                    |
| `public.get_attempt_review(attempt_id)` | o'quvchi (faqat o'ziniki)                          | Topshirilgan urinish tahlili: tanlov — natija `full` bo'lsa; to'g'ri javob va izoh — `answers_visibility` (`after_submit` / `after_end`) ruxsat bersa                                                                                                            |

## Dashboard funksiyalari (3-bosqich)

| Funksiya                     | Xavfsizlik                             | Vazifasi                                                                                                                                                                                                                      |
| ---------------------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `public.dashboard_teacher()` | **SECURITY INVOKER** — RLS amal qiladi | Kartalar (o'quvchilar, sinflar, banklar, imtihonlar, faol/yakunlangan, o'rtacha ball) va grafik ma'lumotlari (imtihonlar/sinflar bo'yicha o'rtacha, top-5 o'quvchi, dinamika). O'qituvchi — o'ziniki, admin/owner — tashkilot |
| `public.dashboard_student()` | **SECURITY INVOKER**                   | Profil, sinf, mavjud imtihonlar (`canStart` — faqat faol oynada va urinish qolgan bo'lsa), tarix                                                                                                                              |

### Natija ko'rinishi qoidasi (`exams.show_results`) — bazada majburiy

| Qiymat         | O'quvchi o'z natijasini ko'radimi?       |
| -------------- | ---------------------------------------- |
| `after_submit` | Ha, baholangandan keyin                  |
| `after_end`    | Faqat imtihon oynasi (`end_at`) tugagach |
| `never`        | Yo'q (o'qituvchi ko'radi)                |

Qoida `exam_results` va `student_answers` RLS'ida (`private.can_see_own_result`) amal qiladi.
`exam_attempts.score/max_score` ustunlari mijozga umuman berilmaydi (ustun darajasidagi GRANT).

### Audit jurnali (10-bosqich)

`audit_logs` jadvali o'zgarmas (UPDATE/DELETE taqiqlangan) va RLS bilan faqat admin/egaga ochiq.
O'qituvchi yozuvlarni faqat `public.teacher_audit_log(params)` (SECURITY DEFINER) orqali ko'radi:

| Kim         | Ko'radigan yozuvlar                                                                                                                                         |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| o'qituvchi  | o'zi bajargan amallar; o'z imtihoni (`exam`) va undagi urinishlar (`exam_attempt`); o'z banki (`question_bank`); o'z sinfidagi o'quvchi profili (`profile`) |
| admin / ega | tashkilotning barcha yozuvlari, IP manzil bilan                                                                                                             |
| o'quvchi    | hech narsa (`forbidden`)                                                                                                                                    |

Filtrlar: `q` (bajaruvchi ismi/logini), `category` (`auth`, `attempt`, `exam`, `results`, `questions`, `roster`, `other`), `status`, `from`/`to` (`YYYY-MM-DD`, Toshkent kuni), `page`, `pageSize` (≤ 200). IP manzil o'qituvchiga qaytarilmaydi. Test: `supabase/tests/audit_test.sql` (25 tekshiruv).

### Natijalar va analitika (9-bosqich)

| Funksiya                                 | Kim                                                     | Vazifasi                                                                                                                                  |
| ---------------------------------------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `public.teacher_results(params)`         | o'qituvchi/admin (SECURITY DEFINER + `can_manage_exam`) | Server-side sahifalash (≤ 1000), qidiruv, filtr (imtihon, sinf, holat), saralash, min/max/o'rtacha. Noto'g'ri parametr standartga tushadi |
| `public.teacher_results_filters()`       | o'qituvchi/admin                                        | Filtr variantlari: boshqariladigan imtihonlar va sinflar                                                                                  |
| `public.teacher_attempt_detail(attempt)` | o'qituvchi/admin                                        | Har savol: matn, o'quvchi javobi, to'g'ri javob, natija, izoh, savol vaqti                                                                |
| `public.exam_item_analysis(exam)`        | o'qituvchi/admin                                        | Qiyinlik p, diskriminatsiya D (yuqori/past 27%), distraktorlar (jami/yuqori/past)                                                         |
| `public.mark_notifications_read(ids)`    | har kim (faqat o'ziniki)                                | O'qildi deb belgilash, idempotent                                                                                                         |

- `attempt_questions.time_spent_seconds` — savolga sarflangan taxminiy vaqt (heartbeat `p_dwell`, MAX bilan, o'tgan vaqtdan oshmaydi). Ballga ta'sir qilmaydi.
- `notifications.link`, `notifications.dedupe_key` (`user_id + dedupe_key` noyob): `exam_completed` — imtihon holati `completed` ga o'tganda (trigger), `exam_reminder` — boshlanishidan ≤ 60 daqiqa oldin (cron, `sync_exam_statuses`).

### Baholash (8-bosqich)

- Faqat `grade_attempt` yozadi: `exam_results` ga hech kim (o'quvchi ham, o'qituvchi ham) to'g'ridan-to'g'ri yoza olmaydi.
- Hisob faqat snapshot (`attempt_questions.points`, `snapshot.options`) + `question_answer_keys` asosida; snapshot'da yo'q variant to'g'ri hisoblanmaydi.
- `percent = score / max_score * 100`, `max_score = 0` bo'lsa `0`. `time_spent_seconds = min(submitted_at, deadline_at) − started_at`.
- Imtihonda ishlatilgan savolning kaliti va variantlarini o'zgartirish/o'chirish trigger bilan taqiqlangan (`question_in_use`).

## Tekshirish

```text
Supabase Dashboard → SQL Editor → supabase/tests/rls_test.sql → Run
```

Natija jadvalining birinchi qatori: `109 / 109 o'tdi · ✅ HAMMASI YASHIL`. Test ma'lumotlari oxirida
avtomatik bekor qilinadi (rollback) — bazada iz qolmaydi.
