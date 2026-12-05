-- =====================================================================
-- EduTest Pro — 1-bosqich: asosiy sxema, RLS va RPC asoslari
--
-- Tamoyillar:
--   * Barcha public jadvallarda RLS yoqilgan, default deny (policy bo'lmasa — hech narsa).
--   * anon roli hech qanday jadvalni ko'rmaydi.
--   * To'g'ri javoblar faqat question_answer_keys jadvalida; o'quvchi uchun policy YO'Q.
--   * O'quvchi hech qanday jadvalga to'g'ridan-to'g'ri yozmaydi: urinish/javob/baholash
--     server (service_role) yoki SECURITY DEFINER funksiyalar orqali.
--   * Vaqt nazorati bazada: muddati o'tgan urinishga javob yozib bo'lmaydi (trigger).
--   * SECURITY DEFINER funksiyalarda `set search_path = ''` va to'liq nomlar.
--   * Yordamchi funksiyalar `private` sxemasida (PostgREST orqali RPC sifatida ochilmaydi).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. 0-bosqichdagi vaqtinchalik obyektlarni olib tashlash
--    (jadvallar bo'sh bo'lishi shart — aks holda migratsiya to'xtaydi).
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.profiles') is not null
     and exists (select 1 from public.profiles) then
    raise exception '0-bosqich profiles jadvalida ma''lumot bor — avtomatik ko''chirish ko''zda tutilmagan';
  end if;
  if to_regclass('public.audit_logs') is not null
     and exists (select 1 from public.audit_logs) then
    raise exception '0-bosqich audit_logs jadvalida ma''lumot bor — avtomatik ko''chirish ko''zda tutilmagan';
  end if;
end
$$;

drop table if exists public.audit_logs cascade;
drop table if exists public.profiles cascade;
drop function if exists public.auth_role() cascade;
drop function if exists public.audit_logs_immutable() cascade;
drop function if exists public.set_updated_at() cascade;
drop type if exists public.app_role cascade;

-- ---------------------------------------------------------------------
-- 1. Sxemalar va enumlar
-- ---------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

create type public.user_role      as enum ('owner', 'admin', 'teacher', 'student');
create type public.exam_status    as enum ('draft', 'scheduled', 'active', 'completed', 'archived');
create type public.attempt_status as enum ('in_progress', 'submitted', 'expired', 'graded');
create type public.question_type  as enum ('mcq', 'true_false');
create type public.difficulty     as enum ('easy', 'medium', 'hard');
create type public.import_status  as enum ('pending', 'processing', 'completed', 'failed');
create type public.import_item_status as enum ('pending', 'imported', 'failed', 'skipped');

-- ---------------------------------------------------------------------
-- 2. Umumiy trigger funksiyalari
-- ---------------------------------------------------------------------
create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create function private.forbid_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception '%: % taqiqlangan (yozuv o''zgarmas)', tg_table_name, tg_op
    using errcode = '42501';
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Jadvallar
-- ---------------------------------------------------------------------

-- 3.1 Tashkilotlar (maktab / o'quv markazi)
create table public.organizations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 2 and 200),
  slug        text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$'),
  timezone    text not null default 'Asia/Tashkent',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);

-- 3.2 Profil — har bir auth foydalanuvchisiga bitta. Login tashkilot ichida noyob.
create table public.profiles (
  id                   uuid primary key default gen_random_uuid()
                       references auth.users (id) on delete cascade,
  organization_id      uuid not null references public.organizations (id) on delete restrict,
  login                text not null
                       check (login = lower(login) and login ~ '^[a-z0-9][a-z0-9._-]{2,31}$'),
  full_name            text not null check (char_length(full_name) between 1 and 200),
  is_active            boolean not null default true,
  must_change_password boolean not null default true,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  deleted_at           timestamptz,
  constraint profiles_org_login_key unique (organization_id, login)
);

-- 3.3 A'zolik va rol (rolning yagona manbasi)
create table public.organization_members (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  role            public.user_role not null,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint organization_members_org_user_key unique (organization_id, user_id)
);

-- 3.4 Fanlar
create table public.subjects (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name            text not null check (char_length(name) between 1 and 100),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  constraint subjects_id_org_key unique (id, organization_id)
);
create unique index subjects_org_name_key
  on public.subjects (organization_id, lower(name)) where deleted_at is null;

-- 3.5 Sinflar / guruhlar
create table public.classes (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name            text not null check (char_length(name) between 1 and 50),
  grade           smallint check (grade between 1 and 12),
  academic_year   text not null check (academic_year ~ '^\d{4}-\d{4}$'),
  teacher_id      uuid references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  constraint classes_id_org_key unique (id, organization_id)
);
create unique index classes_org_name_year_key
  on public.classes (organization_id, lower(name), academic_year) where deleted_at is null;

-- 3.6 Sinf o'quvchilari
create table public.class_students (
  id          uuid primary key default gen_random_uuid(),
  class_id    uuid not null references public.classes (id) on delete cascade,
  student_id  uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint class_students_class_student_key unique (class_id, student_id)
);

-- 3.7 Savollar banki
create table public.question_banks (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  owner_id        uuid not null references public.profiles (id) on delete restrict,
  subject_id      uuid,
  title           text not null check (char_length(title) between 1 and 200),
  description     text check (char_length(description) <= 2000),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  constraint question_banks_id_org_key unique (id, organization_id),
  constraint question_banks_subject_fk foreign key (subject_id, organization_id)
    references public.subjects (id, organization_id) on delete restrict
);

-- 3.8 Savollar (to'g'ri javobsiz!)
create table public.questions (
  id          uuid primary key default gen_random_uuid(),
  bank_id     uuid not null references public.question_banks (id) on delete cascade,
  type        public.question_type not null default 'mcq',
  difficulty  public.difficulty not null default 'medium',
  text        text not null check (char_length(text) between 1 and 5000),
  topic       text check (char_length(topic) <= 200),
  points      numeric(6, 2) not null default 1 check (points >= 0),
  media_path  text check (char_length(media_path) <= 500),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);

-- 3.9 Javob variantlari (to'g'riligi belgisi YO'Q)
create table public.question_options (
  id          uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions (id) on delete cascade,
  position    smallint not null check (position between 1 and 10),
  text        text not null check (char_length(text) between 1 and 2000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint question_options_question_position_key unique (question_id, position),
  constraint question_options_question_id_id_key unique (question_id, id)
);

-- 3.10 To'g'ri javob kaliti — o'quvchiga hech qachon ko'rinmaydi
create table public.question_answer_keys (
  id                uuid primary key default gen_random_uuid(),
  question_id       uuid not null unique references public.questions (id) on delete cascade,
  correct_option_id uuid not null,
  explanation       text check (char_length(explanation) <= 5000),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  -- to'g'ri variant aynan shu savolga tegishli bo'lishi shart
  constraint question_answer_keys_option_fk foreign key (question_id, correct_option_id)
    references public.question_options (question_id, id) on delete cascade
);

-- 3.11 Import (Word/Excel)
create table public.import_jobs (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  bank_id         uuid not null,
  created_by      uuid not null references public.profiles (id) on delete restrict,
  source_filename text not null check (char_length(source_filename) between 1 and 255),
  storage_path    text check (char_length(storage_path) <= 500),
  status          public.import_status not null default 'pending',
  total_items     integer not null default 0 check (total_items >= 0),
  imported_items  integer not null default 0 check (imported_items >= 0),
  failed_items    integer not null default 0 check (failed_items >= 0),
  error           text check (char_length(error) <= 2000),
  started_at      timestamptz,
  finished_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint import_jobs_bank_fk foreign key (bank_id, organization_id)
    references public.question_banks (id, organization_id) on delete cascade,
  constraint import_jobs_finished_check check (finished_at is null or started_at is null or finished_at >= started_at)
);

create table public.import_job_items (
  id          uuid primary key default gen_random_uuid(),
  job_id      uuid not null references public.import_jobs (id) on delete cascade,
  row_no      integer not null check (row_no >= 1),
  payload     jsonb not null default '{}'::jsonb,
  status      public.import_item_status not null default 'pending',
  error       text check (char_length(error) <= 2000),
  question_id uuid references public.questions (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint import_job_items_job_row_key unique (job_id, row_no)
);

-- 3.12 Imtihonlar
create table public.exams (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references public.organizations (id) on delete cascade,
  bank_id             uuid not null,
  subject_id          uuid,
  created_by          uuid not null references public.profiles (id) on delete restrict,
  title               text not null check (char_length(title) between 1 and 200),
  description         text check (char_length(description) <= 2000),
  status              public.exam_status not null default 'draft',
  duration_minutes    integer not null check (duration_minutes > 0 and duration_minutes <= 600),
  start_at            timestamptz,
  end_at              timestamptz,
  question_count      integer not null check (question_count > 0 and question_count <= 500),
  max_attempts        integer not null default 1 check (max_attempts >= 1 and max_attempts <= 10),
  shuffle_questions   boolean not null default true,
  shuffle_options     boolean not null default true,
  pass_percent        numeric(5, 2) not null default 0 check (pass_percent between 0 and 100),
  show_results        text not null default 'after_submit'
                      check (show_results in ('never', 'after_submit', 'after_end')),
  selection_rules     jsonb not null default '{}'::jsonb,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  deleted_at          timestamptz,
  constraint exams_id_org_key unique (id, organization_id),
  constraint exams_bank_fk foreign key (bank_id, organization_id)
    references public.question_banks (id, organization_id) on delete restrict,
  constraint exams_subject_fk foreign key (subject_id, organization_id)
    references public.subjects (id, organization_id) on delete restrict,
  constraint exams_window_check check (end_at is null or start_at is null or end_at > start_at),
  constraint exams_scheduled_has_window check (status = 'draft' or (start_at is not null and end_at is not null))
);
create index exams_org_status_idx on public.exams (organization_id, status) where deleted_at is null;
create index exams_status_start_idx on public.exams (status, start_at) where deleted_at is null;

-- 3.13 Imtihon tayinlash (sinfga yoki alohida o'quvchiga)
create table public.exam_assignments (
  id          uuid primary key default gen_random_uuid(),
  exam_id     uuid not null references public.exams (id) on delete cascade,
  class_id    uuid references public.classes (id) on delete cascade,
  student_id  uuid references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint exam_assignments_target_check check (num_nonnulls(class_id, student_id) = 1)
);
create unique index exam_assignments_exam_class_key
  on public.exam_assignments (exam_id, class_id) where class_id is not null;
create unique index exam_assignments_exam_student_key
  on public.exam_assignments (exam_id, student_id) where student_id is not null;

-- 3.14 Urinishlar — deadline serverda saqlanadi
create table public.exam_attempts (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  exam_id         uuid not null,
  student_id      uuid not null references public.profiles (id) on delete cascade,
  attempt_no      integer not null default 1 check (attempt_no >= 1),
  status          public.attempt_status not null default 'in_progress',
  started_at      timestamptz not null default now(),
  deadline_at     timestamptz not null,
  submitted_at    timestamptz,
  score           numeric(8, 2) check (score >= 0),
  max_score       numeric(8, 2) check (max_score >= 0),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint exam_attempts_exam_fk foreign key (exam_id, organization_id)
    references public.exams (id, organization_id) on delete cascade,
  constraint exam_attempts_exam_student_no_key unique (exam_id, student_id, attempt_no),
  constraint exam_attempts_deadline_check check (deadline_at > started_at),
  constraint exam_attempts_score_le_max check (score is null or max_score is null or score <= max_score)
);
create index exam_attempts_student_idx on public.exam_attempts (student_id, created_at desc);
create index exam_attempts_exam_status_idx on public.exam_attempts (exam_id, status);

-- 3.15 Urinish savollari — yaratilgan paytdagi SNAPSHOT (to'g'ri javobsiz)
create table public.attempt_questions (
  id          uuid primary key default gen_random_uuid(),
  attempt_id  uuid not null references public.exam_attempts (id) on delete cascade,
  question_id uuid not null references public.questions (id) on delete restrict,
  position    integer not null check (position >= 1),
  points      numeric(6, 2) not null check (points >= 0),
  -- {"text": "...", "type": "mcq", "points": 1, "options": [{"id": "...", "position": 1, "text": "..."}]}
  snapshot    jsonb not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint attempt_questions_attempt_position_key unique (attempt_id, position),
  constraint attempt_questions_attempt_question_key unique (attempt_id, question_id),
  constraint attempt_questions_snapshot_shape check (
    jsonb_typeof(snapshot) = 'object'
    and snapshot ? 'text'
    and jsonb_typeof(snapshot -> 'options') = 'array'
  ),
  -- Snapshot'ga to'g'ri javob tushib qolmasligi baza darajasida kafolatlanadi.
  constraint attempt_questions_no_answer_leak check (
    not jsonb_path_exists(snapshot, 'strict $.**.correct_option_id')
    and not jsonb_path_exists(snapshot, 'strict $.**.is_correct')
    and not jsonb_path_exists(snapshot, 'strict $.**.explanation')
  )
);

-- 3.16 O'quvchi javoblari (har savolga bitta)
create table public.student_answers (
  id                  uuid primary key default gen_random_uuid(),
  attempt_id          uuid not null references public.exam_attempts (id) on delete cascade,
  attempt_question_id uuid not null unique references public.attempt_questions (id) on delete cascade,
  selected_option_id  uuid,
  answered_at         timestamptz not null default now(),
  is_correct          boolean,
  awarded_points      numeric(6, 2) check (awarded_points >= 0),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index student_answers_attempt_idx on public.student_answers (attempt_id);

-- 3.17 Natijalar
create table public.exam_results (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  attempt_id       uuid not null unique references public.exam_attempts (id) on delete cascade,
  exam_id          uuid not null references public.exams (id) on delete cascade,
  student_id       uuid not null references public.profiles (id) on delete cascade,
  score            numeric(8, 2) not null check (score >= 0),
  max_score        numeric(8, 2) not null check (max_score >= 0),
  percent          numeric(5, 2) not null check (percent between 0 and 100),
  correct_count    integer not null check (correct_count >= 0),
  wrong_count      integer not null check (wrong_count >= 0),
  unanswered_count integer not null check (unanswered_count >= 0),
  passed           boolean not null,
  graded_at        timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint exam_results_score_le_max check (score <= max_score)
);
create index exam_results_exam_student_idx on public.exam_results (exam_id, student_id);
create index exam_results_student_idx on public.exam_results (student_id, graded_at desc);

-- 3.18 Bildirishnomalar
create table public.notifications (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  type            text not null check (char_length(type) between 1 and 50),
  title           text not null check (char_length(title) between 1 and 200),
  body            text check (char_length(body) <= 2000),
  data            jsonb not null default '{}'::jsonb,
  read_at         timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index notifications_user_unread_idx on public.notifications (user_id, created_at desc) where read_at is null;

-- 3.19 Audit jurnali — o'zgarmas
create table public.audit_logs (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations (id) on delete set null,
  actor_id        uuid references auth.users (id) on delete set null,
  actor_role      public.user_role,
  action          text not null check (char_length(action) between 1 and 100),
  status          text not null check (status in ('success', 'denied', 'error')),
  entity_type     text check (char_length(entity_type) <= 100),
  entity_id       text check (char_length(entity_id) <= 200),
  metadata        jsonb not null default '{}'::jsonb,
  ip              text check (char_length(ip) <= 100),
  user_agent      text check (char_length(user_agent) <= 512),
  request_id      text check (char_length(request_id) <= 200),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index audit_logs_org_created_idx on public.audit_logs (organization_id, created_at desc);
create index audit_logs_actor_idx on public.audit_logs (actor_id, created_at desc);
create index audit_logs_action_idx on public.audit_logs (action, created_at desc);

-- 3.20 Tashqi kalitlar uchun indekslar (JOIN va RLS tezligi)
create index profiles_org_idx               on public.profiles (organization_id);
create index organization_members_user_idx  on public.organization_members (user_id);
create index classes_teacher_idx            on public.classes (teacher_id);
create index class_students_student_idx     on public.class_students (student_id);
create index question_banks_org_idx         on public.question_banks (organization_id);
create index question_banks_owner_idx       on public.question_banks (owner_id);
create index question_banks_subject_idx     on public.question_banks (subject_id);
create index questions_bank_idx             on public.questions (bank_id) where deleted_at is null;
create index import_jobs_org_idx            on public.import_jobs (organization_id, created_at desc);
create index import_jobs_bank_idx           on public.import_jobs (bank_id);
create index import_jobs_created_by_idx     on public.import_jobs (created_by);
create index import_job_items_question_idx  on public.import_job_items (question_id);
create index exams_bank_idx                 on public.exams (bank_id);
create index exams_subject_idx              on public.exams (subject_id);
create index exams_created_by_idx           on public.exams (created_by);
create index exam_assignments_class_idx     on public.exam_assignments (class_id);
create index exam_assignments_student_idx   on public.exam_assignments (student_id);
create index exam_attempts_org_idx          on public.exam_attempts (organization_id);
create index attempt_questions_question_idx on public.attempt_questions (question_id);
create index exam_results_org_idx           on public.exam_results (organization_id);

-- ---------------------------------------------------------------------
-- 4. updated_at triggerlari va o'zgarmaslik qoidalari
-- ---------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'organizations', 'profiles', 'organization_members', 'subjects', 'classes',
    'class_students', 'question_banks', 'questions', 'question_options',
    'question_answer_keys', 'import_jobs', 'import_job_items', 'exams',
    'exam_assignments', 'exam_attempts', 'attempt_questions', 'student_answers',
    'exam_results', 'notifications'
  ] loop
    execute format(
      'create trigger %I before update on public.%I for each row execute function private.set_updated_at()',
      t || '_set_updated_at', t);
  end loop;
end
$$;

-- audit_logs: UPDATE/DELETE hech kimga (service_role'ga ham) ruxsat etilmaydi.
create trigger audit_logs_immutable
  before update or delete on public.audit_logs
  for each row execute function private.forbid_change();

-- attempt_questions: snapshot yaratilgandan keyin o'zgarmaydi.
create function private.guard_attempt_question_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.snapshot is distinct from old.snapshot
     or new.question_id is distinct from old.question_id
     or new.attempt_id is distinct from old.attempt_id
     or new.points is distinct from old.points
     or new.position is distinct from old.position then
    raise exception 'attempt_questions snapshot o''zgarmas' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger attempt_questions_guard
  before update on public.attempt_questions
  for each row execute function private.guard_attempt_question_update();

-- student_answers: javob faqat ochiq urinishga va deadline'gacha yoziladi; variant snapshot'da bo'lishi shart.
-- Baholash (is_correct/awarded_points) — tanlangan variant o'zgarmagan holda — ruxsat etiladi.
create function private.guard_student_answer()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_attempt   public.exam_attempts%rowtype;
  v_aq        public.attempt_questions%rowtype;
begin
  if tg_op = 'UPDATE'
     and new.selected_option_id is not distinct from old.selected_option_id
     and new.attempt_id = old.attempt_id
     and new.attempt_question_id = old.attempt_question_id then
    return new;  -- faqat baholash ustunlari o'zgarmoqda
  end if;

  select * into v_aq from public.attempt_questions where id = new.attempt_question_id;
  if not found or v_aq.attempt_id <> new.attempt_id then
    raise exception 'Savol bu urinishga tegishli emas' using errcode = '23514';
  end if;

  select * into v_attempt from public.exam_attempts where id = new.attempt_id;
  if v_attempt.status <> 'in_progress' then
    raise exception 'Urinish yopilgan' using errcode = '42501';
  end if;
  if now() > v_attempt.deadline_at then
    raise exception 'Vaqt tugagan' using errcode = '42501';
  end if;

  if new.selected_option_id is not null and not exists (
    select 1
    from jsonb_array_elements(v_aq.snapshot -> 'options') as o
    where o ->> 'id' = new.selected_option_id::text
  ) then
    raise exception 'Tanlangan variant bu savolga tegishli emas' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' or new.selected_option_id is distinct from old.selected_option_id then
    new.answered_at := now();
    new.is_correct := null;
    new.awarded_points := null;
  end if;
  return new;
end;
$$;

create trigger student_answers_guard
  before insert or update on public.student_answers
  for each row execute function private.guard_student_answer();

-- ---------------------------------------------------------------------
-- 5. RLS yordamchi funksiyalari (private, SECURITY DEFINER, STABLE)
-- ---------------------------------------------------------------------
create function private.org_role(p_org uuid)
returns public.user_role
language sql stable security definer
set search_path = ''
as $$
  select m.role
  from public.organization_members m
  join public.profiles p on p.id = m.user_id
  where m.organization_id = p_org
    and m.user_id = (select auth.uid())
    and m.is_active
    and p.is_active
    and p.deleted_at is null
$$;

create function private.has_org_role(p_org uuid, p_roles public.user_role[])
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce(private.org_role(p_org) = any (p_roles), false)
$$;

create function private.is_org_member(p_org uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.org_role(p_org) is not null
$$;

create function private.is_org_admin(p_org uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.has_org_role(p_org, array['owner', 'admin']::public.user_role[])
$$;

create function private.is_org_staff(p_org uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.has_org_role(p_org, array['owner', 'admin', 'teacher']::public.user_role[])
$$;

create function private.can_manage_class(p_class uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.classes c
    where c.id = p_class
      and c.deleted_at is null
      and (
        (c.teacher_id = (select auth.uid()) and private.is_org_staff(c.organization_id))
        or private.is_org_admin(c.organization_id)
      )
  )
$$;

create function private.is_in_class(p_class uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.class_students cs
    join public.classes c on c.id = cs.class_id
    where cs.class_id = p_class
      and cs.student_id = (select auth.uid())
      and c.deleted_at is null
  )
$$;

-- O'qituvchi shu o'quvchining sinf rahbarimi (yoki admin)?
create function private.can_view_student(p_student uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.class_students cs
    join public.classes c on c.id = cs.class_id
    where cs.student_id = p_student
      and c.deleted_at is null
      and c.teacher_id = (select auth.uid())
      and private.is_org_staff(c.organization_id)
  )
  or exists (
    select 1 from public.profiles p
    where p.id = p_student and private.is_org_admin(p.organization_id)
  )
$$;

-- O'quvchini sinfga qo'shish: o'quvchi sinf bilan bir tashkilotda va 'student' rolida bo'lishi shart.
create function private.can_enroll(p_class uuid, p_student uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.can_manage_class(p_class)
     and exists (
       select 1
       from public.classes c
       join public.organization_members m
         on m.organization_id = c.organization_id and m.user_id = p_student
       where c.id = p_class and m.role = 'student' and m.is_active
     )
$$;

create function private.can_manage_bank(p_bank uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.question_banks b
    where b.id = p_bank
      and b.deleted_at is null
      and (
        (b.owner_id = (select auth.uid()) and private.is_org_staff(b.organization_id))
        or private.is_org_admin(b.organization_id)
      )
  )
$$;

create function private.can_manage_question(p_question uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.questions q
    where q.id = p_question and private.can_manage_bank(q.bank_id)
  )
$$;

create function private.can_manage_exam(p_exam uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.exams e
    where e.id = p_exam
      and e.deleted_at is null
      and (
        (e.created_by = (select auth.uid()) and private.is_org_staff(e.organization_id))
        or private.is_org_admin(e.organization_id)
      )
  )
$$;

-- Imtihon joriy o'quvchiga tayinlanganmi (qoralama emas)?
create function private.is_exam_assigned_to_me(p_exam uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.exams e
    join public.exam_assignments a on a.exam_id = e.id
    where e.id = p_exam
      and e.deleted_at is null
      and e.status in ('scheduled', 'active', 'completed')
      and private.has_org_role(e.organization_id, array['student']::public.user_role[])
      and (
        a.student_id = (select auth.uid())
        or (a.class_id is not null and private.is_in_class(a.class_id))
      )
  )
$$;

create function private.can_view_attempt(p_attempt uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.exam_attempts t
    where t.id = p_attempt
      and (t.student_id = (select auth.uid()) or private.can_manage_exam(t.exam_id))
  )
$$;

create function private.can_manage_import_job(p_job uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.import_jobs j
    where j.id = p_job
      and (
        (j.created_by = (select auth.uid()) and private.can_manage_bank(j.bank_id))
        or private.is_org_admin(j.organization_id)
      )
  )
$$;

revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 6. RLS: yoqish va huquqlar (default deny)
-- ---------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'organizations', 'profiles', 'organization_members', 'subjects', 'classes',
    'class_students', 'question_banks', 'questions', 'question_options',
    'question_answer_keys', 'import_jobs', 'import_job_items', 'exams',
    'exam_assignments', 'exam_attempts', 'attempt_questions', 'student_answers',
    'exam_results', 'notifications', 'audit_logs'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end
$$;

-- O'qituvchi/admin to'g'ridan-to'g'ri (RLS ostida) yoza oladigan jadvallar.
grant insert, update on public.subjects, public.classes, public.question_banks,
  public.questions, public.question_answer_keys, public.import_jobs,
  public.import_job_items, public.exams to authenticated;
grant insert, update, delete on public.class_students, public.question_options,
  public.exam_assignments to authenticated;
grant update (name, timezone) on public.organizations to authenticated;
grant update (read_at) on public.notifications to authenticated;

-- ---------------------------------------------------------------------
-- 7. Policy'lar
-- ---------------------------------------------------------------------

-- organizations
create policy organizations_select on public.organizations
  for select to authenticated
  using (deleted_at is null and private.is_org_member(id));
create policy organizations_update_owner on public.organizations
  for update to authenticated
  using (private.has_org_role(id, array['owner']::public.user_role[]))
  with check (private.has_org_role(id, array['owner']::public.user_role[]));

-- profiles (yozish — faqat server orqali)
create policy profiles_select on public.profiles
  for select to authenticated
  using (
    id = (select auth.uid())
    or private.is_org_admin(organization_id)
    or private.can_view_student(id)
  );

-- organization_members (yozish — faqat server orqali)
create policy organization_members_select on public.organization_members
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or private.is_org_admin(organization_id)
    or private.can_view_student(user_id)
  );

-- subjects
create policy subjects_select on public.subjects
  for select to authenticated
  using (deleted_at is null and private.is_org_member(organization_id));
create policy subjects_insert on public.subjects
  for insert to authenticated
  with check (private.is_org_admin(organization_id));
create policy subjects_update on public.subjects
  for update to authenticated
  using (private.is_org_admin(organization_id))
  with check (private.is_org_admin(organization_id));

-- classes
create policy classes_select on public.classes
  for select to authenticated
  using (
    deleted_at is null
    and (
      private.is_org_admin(organization_id)
      or (teacher_id = (select auth.uid()) and private.is_org_staff(organization_id))
      or private.is_in_class(id)
    )
  );
create policy classes_insert on public.classes
  for insert to authenticated
  with check (private.is_org_admin(organization_id));
create policy classes_update on public.classes
  for update to authenticated
  using (private.is_org_admin(organization_id))
  with check (private.is_org_admin(organization_id));

-- class_students
create policy class_students_select on public.class_students
  for select to authenticated
  using (student_id = (select auth.uid()) or private.can_manage_class(class_id));
create policy class_students_insert on public.class_students
  for insert to authenticated
  with check (private.can_enroll(class_id, student_id));
create policy class_students_update on public.class_students
  for update to authenticated
  using (private.can_manage_class(class_id))
  with check (private.can_enroll(class_id, student_id));
create policy class_students_delete on public.class_students
  for delete to authenticated
  using (private.can_manage_class(class_id));

-- question_banks (o'quvchi uchun policy YO'Q)
create policy question_banks_select on public.question_banks
  for select to authenticated
  using (private.can_manage_bank(id));
create policy question_banks_insert on public.question_banks
  for insert to authenticated
  with check (
    (owner_id = (select auth.uid()) and private.is_org_staff(organization_id))
    or private.is_org_admin(organization_id)
  );
create policy question_banks_update on public.question_banks
  for update to authenticated
  using (private.can_manage_bank(id))
  with check (
    (owner_id = (select auth.uid()) and private.is_org_staff(organization_id))
    or private.is_org_admin(organization_id)
  );

-- questions / options / answer keys (o'quvchi uchun policy YO'Q)
create policy questions_all on public.questions
  for all to authenticated
  using (private.can_manage_bank(bank_id))
  with check (private.can_manage_bank(bank_id));
create policy question_options_all on public.question_options
  for all to authenticated
  using (private.can_manage_question(question_id))
  with check (private.can_manage_question(question_id));
create policy question_answer_keys_all on public.question_answer_keys
  for all to authenticated
  using (private.can_manage_question(question_id))
  with check (private.can_manage_question(question_id));

-- import
create policy import_jobs_select on public.import_jobs
  for select to authenticated
  using (private.can_manage_import_job(id));
create policy import_jobs_insert on public.import_jobs
  for insert to authenticated
  with check (created_by = (select auth.uid()) and private.can_manage_bank(bank_id));
create policy import_jobs_update on public.import_jobs
  for update to authenticated
  using (private.can_manage_import_job(id))
  with check (private.can_manage_bank(bank_id));
create policy import_job_items_all on public.import_job_items
  for all to authenticated
  using (private.can_manage_import_job(job_id))
  with check (private.can_manage_import_job(job_id));

-- exams
create policy exams_select on public.exams
  for select to authenticated
  using (private.can_manage_exam(id) or private.is_exam_assigned_to_me(id));
create policy exams_insert on public.exams
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and private.is_org_staff(organization_id)
    and private.can_manage_bank(bank_id)
  );
create policy exams_update on public.exams
  for update to authenticated
  using (private.can_manage_exam(id))
  with check (
    private.can_manage_bank(bank_id)
    and (
      (created_by = (select auth.uid()) and private.is_org_staff(organization_id))
      or private.is_org_admin(organization_id)
    )
  );

-- exam_assignments
create policy exam_assignments_select on public.exam_assignments
  for select to authenticated
  using (
    private.can_manage_exam(exam_id)
    or (private.is_exam_assigned_to_me(exam_id)
        and (student_id = (select auth.uid()) or private.is_in_class(class_id)))
  );
create policy exam_assignments_insert on public.exam_assignments
  for insert to authenticated
  with check (
    private.can_manage_exam(exam_id)
    and (class_id is null or private.can_manage_class(class_id))
    and (student_id is null or private.can_view_student(student_id))
  );
create policy exam_assignments_delete on public.exam_assignments
  for delete to authenticated
  using (private.can_manage_exam(exam_id));

-- urinishlar, savollar, javoblar, natijalar — faqat o'qish (yozish server/RPC orqali)
create policy exam_attempts_select on public.exam_attempts
  for select to authenticated
  using (student_id = (select auth.uid()) or private.can_manage_exam(exam_id));
create policy attempt_questions_select on public.attempt_questions
  for select to authenticated
  using (private.can_view_attempt(attempt_id));
create policy student_answers_select on public.student_answers
  for select to authenticated
  using (private.can_view_attempt(attempt_id));
create policy exam_results_select on public.exam_results
  for select to authenticated
  using (student_id = (select auth.uid()) or private.can_manage_exam(exam_id));

-- notifications: faqat o'zinikini ko'radi va "o'qildi" deb belgilaydi
create policy notifications_select on public.notifications
  for select to authenticated
  using (user_id = (select auth.uid()));
create policy notifications_update on public.notifications
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- audit_logs: faqat tashkilot admini/egasi o'qiydi
create policy audit_logs_select on public.audit_logs
  for select to authenticated
  using (organization_id is not null and private.is_org_admin(organization_id));

-- ---------------------------------------------------------------------
-- 8. RPC: baholash (faqat server — service_role)
-- ---------------------------------------------------------------------
create function public.grade_attempt(p_attempt_id uuid)
returns public.exam_results
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempt   public.exam_attempts%rowtype;
  v_exam      public.exams%rowtype;
  v_result    public.exam_results%rowtype;
  v_max       numeric(8, 2);
  v_score     numeric(8, 2);
  v_total     integer;
  v_correct   integer;
  v_answered  integer;
  v_percent   numeric(5, 2);
begin
  -- Bir vaqtda ikki marta baholanmasligi uchun qulf.
  select * into v_attempt from public.exam_attempts where id = p_attempt_id for update;
  if not found then
    raise exception 'Urinish topilmadi' using errcode = 'P0002';
  end if;

  -- Idempotent: allaqachon baholangan bo'lsa mavjud natijani qaytaradi.
  if v_attempt.status = 'graded' then
    select * into v_result from public.exam_results where attempt_id = p_attempt_id;
    return v_result;
  end if;

  if v_attempt.status = 'in_progress' then
    if now() <= v_attempt.deadline_at then
      raise exception 'Urinish hali yakunlanmagan' using errcode = '55000';
    end if;
    v_attempt.status := 'expired';
  end if;

  select * into v_exam from public.exams where id = v_attempt.exam_id;

  -- Har bir javobni kalit bilan solishtirish (ball snapshot'dagi qiymatdan olinadi).
  update public.student_answers sa
  set is_correct = (sa.selected_option_id is not null
                    and sa.selected_option_id = k.correct_option_id),
      awarded_points = case
        when sa.selected_option_id is not null and sa.selected_option_id = k.correct_option_id
          then aq.points
        else 0
      end
  from public.attempt_questions aq
  left join public.question_answer_keys k on k.question_id = aq.question_id
  where sa.attempt_question_id = aq.id
    and aq.attempt_id = p_attempt_id;

  select coalesce(sum(aq.points), 0), count(*)
    into v_max, v_total
  from public.attempt_questions aq
  where aq.attempt_id = p_attempt_id;

  select coalesce(sum(sa.awarded_points), 0),
         count(*) filter (where sa.is_correct),
         count(*) filter (where sa.selected_option_id is not null)
    into v_score, v_correct, v_answered
  from public.student_answers sa
  where sa.attempt_id = p_attempt_id;

  v_percent := case when v_max > 0 then round(v_score * 100 / v_max, 2) else 0 end;

  insert into public.exam_results (
    organization_id, attempt_id, exam_id, student_id, score, max_score, percent,
    correct_count, wrong_count, unanswered_count, passed
  ) values (
    v_attempt.organization_id, v_attempt.id, v_attempt.exam_id, v_attempt.student_id,
    v_score, v_max, v_percent,
    v_correct, v_answered - v_correct, v_total - v_answered,
    v_percent >= v_exam.pass_percent
  )
  on conflict (attempt_id) do nothing;

  update public.exam_attempts
  set status = 'graded',
      score = v_score,
      max_score = v_max,
      submitted_at = coalesce(submitted_at, least(now(), deadline_at))
  where id = p_attempt_id;

  select * into v_result from public.exam_results where attempt_id = p_attempt_id;
  return v_result;
end;
$$;

revoke all on function public.grade_attempt(uuid) from public, anon, authenticated;
grant execute on function public.grade_attempt(uuid) to service_role;

comment on function public.grade_attempt(uuid) is
  'Urinishni serverda baholaydi (idempotent). Faqat service_role chaqira oladi.';
comment on table public.question_answer_keys is
  'To''g''ri javoblar. O''quvchi uchun RLS policy yo''q — hech qachon ko''rinmaydi.';
comment on table public.attempt_questions is
  'Urinish yaratilgan paytdagi savol snapshot''i (to''g''ri javobsiz, CHECK bilan kafolatlangan).';
