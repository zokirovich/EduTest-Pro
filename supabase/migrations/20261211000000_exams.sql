-- =====================================================================
-- EduTest Pro — 6-bosqich: imtihon yaratish va random generator
--
--   * exams: savol bali, umumiy ball, natija va to'g'ri javob ko'rinishi, nusxa manbasi.
--   * Holat avtomatikasi: private.exam_effective_status() — so'rov paytidagi tekshiruv;
--     public.sync_exam_statuses() — saqlangan holatni yangilaydi (pg_cron har daqiqada, bo'lsa).
--   * Faol/yakunlangan imtihonning muhim sozlamalari trigger bilan bloklanadi.
--   * save_exam / set_exam_status / copy_exam / soft_delete_exam / list_exams / get_exam /
--     exam_form_options — o'qituvchi amallari (RLS ostida, faqat soft delete — definer).
--   * Generator: public.start_exam_attempt() — bitta tranzaksiyada, imtihon bo'yicha qulf bilan:
--     CSPRNG (pgcrypto gen_random_bytes, rejection sampling) + Fisher–Yates; teng taqsimot
--     (exam_question_usage hisoblagichi); bir urinishda takror yo'q; variant bir marta yaratiladi.
-- Qayta ishga tushirishga mo'ljallanmagan (oddiy migratsiya), lekin pg_cron qismi xavfsiz.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Yangi ustunlar
-- ---------------------------------------------------------------------
alter table public.exams
  add column question_points numeric(6, 2) not null default 1
    check (question_points > 0 and question_points <= 100),
  add column total_points numeric(10, 2) generated always as (question_count * question_points) stored,
  add column result_visibility text not null default 'full'
    check (result_visibility in ('none', 'percent', 'full')),
  add column answers_visibility text not null default 'never'
    check (answers_visibility in ('never', 'after_submit', 'after_end')),
  add column copied_from uuid references public.exams (id) on delete set null;

comment on column public.exams.result_visibility is
  'O''quvchiga natija: none — ko''rsatilmaydi, percent — faqat ball/foiz, full — har savol bo''yicha.';
comment on column public.exams.answers_visibility is
  'To''g''ri javoblar: never, after_submit (topshirgach), after_end (imtihon tugagach).';

-- show_results (3-bosqich RLS qoidasi) natija ko'rinishidan kelib chiqadi.
create function private.exams_sync_show_results()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Eski ustun to'g'ridan-to'g'ri o'zgartirilsa (3-bosqich qoidasi): natija ko'rinishi unga moslanadi.
  if tg_op = 'UPDATE' and new.show_results is distinct from old.show_results
     and new.result_visibility is not distinct from old.result_visibility then
    if new.show_results = 'never' then
      new.result_visibility := 'none';
    elsif old.result_visibility = 'none' then
      new.result_visibility := 'full';
    end if;
  elsif new.result_visibility = 'none' then
    new.show_results := 'never';
  elsif new.show_results = 'never' then
    new.show_results := 'after_submit';
  end if;
  return new;
end;
$$;

create trigger exams_sync_show_results
  before insert or update of result_visibility, show_results on public.exams
  for each row execute function private.exams_sync_show_results();

update public.exams set result_visibility = 'none' where show_results = 'never';

-- O'quvchi o'z javoblarini (to'g'ri/noto'g'ri) faqat "to'liq" rejimda ko'radi.
create or replace function private.can_view_own_answers(p_attempt uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.exam_attempts t
    join public.exams e on e.id = t.exam_id
    where t.id = p_attempt
      and t.student_id = (select auth.uid())
      and (t.status = 'in_progress'
           or (e.result_visibility = 'full' and private.can_see_own_result(t.exam_id)))
  )
$$;

-- ---------------------------------------------------------------------
-- 2. Holat avtomatikasi
-- ---------------------------------------------------------------------
create function private.exam_effective_status(
  p_status public.exam_status, p_start timestamptz, p_end timestamptz)
returns public.exam_status
language sql stable
set search_path = ''
as $$
  select case
    when p_status in ('scheduled', 'active') and p_end is not null and now() >= p_end
      then 'completed'::public.exam_status
    when p_status = 'scheduled' and p_start is not null and now() >= p_start
      then 'active'::public.exam_status
    else p_status
  end
$$;

create function public.sync_exam_statuses(p_exam uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  update public.exams e
     set status = private.exam_effective_status(e.status, e.start_at, e.end_at),
         updated_at = now()
   where e.deleted_at is null
     and e.status in ('scheduled', 'active')
     and (p_exam is null or e.id = p_exam)
     and private.exam_effective_status(e.status, e.start_at, e.end_at) <> e.status;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

comment on function public.sync_exam_statuses(uuid) is
  'Vaqt bo''yicha holat: scheduled → active → completed. Faqat haqiqatga moslaydi (xavfsiz).';

-- pg_cron bo'lsa har daqiqada; bo'lmasa holat baribir so'rov paytida hisoblanadi.
do $$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron mavjud emas (%). Holatlar so''rov paytida hisoblanadi.', sqlerrm;
    return;
  end;
  perform cron.schedule('edutest-exam-statuses', '* * * * *', 'select public.sync_exam_statuses()');
  raise notice 'pg_cron: edutest-exam-statuses har daqiqada ishlaydi.';
exception when others then
  raise notice 'pg_cron jadvali yaratilmadi (%). Holatlar so''rov paytida hisoblanadi.', sqlerrm;
end
$$;

-- ---------------------------------------------------------------------
-- 3. Faol imtihonning muhim sozlamalari o'zgarmaydi
-- ---------------------------------------------------------------------
create function private.exams_guard_locked()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Qoida oxirgi foydalanuvchi (authenticated) o'zgartirishlari uchun; ishonchli server kodi
  -- (service_role) va tizim vazifalari (cron, migratsiya) bunga bo'ysunmaydi.
  if current_user <> 'authenticated' then
    return new;
  end if;
  if old.status in ('active', 'completed', 'archived')
     or private.exam_effective_status(old.status, old.start_at, old.end_at) in ('active', 'completed')
     or exists (select 1 from public.exam_attempts t where t.exam_id = old.id) then
    if new.bank_id is distinct from old.bank_id
       or new.question_count is distinct from old.question_count
       or new.question_points is distinct from old.question_points
       or new.duration_minutes is distinct from old.duration_minutes
       or new.max_attempts is distinct from old.max_attempts
       or new.shuffle_questions is distinct from old.shuffle_questions
       or new.shuffle_options is distinct from old.shuffle_options
       or new.pass_percent is distinct from old.pass_percent
       or new.start_at is distinct from old.start_at
       or new.end_at < old.end_at
       or (new.end_at is null and old.end_at is not null) then
      raise exception 'Imtihon boshlangan: savollar, ball, vaqt va urinishlar sozlamalarini o''zgartirib bo''lmaydi'
        using errcode = 'P0001', hint = 'exam_locked';
    end if;
  end if;
  return new;
end;
$$;

create trigger exams_guard_locked
  before update on public.exams
  for each row execute function private.exams_guard_locked();

-- Yaratilgan variant (snapshot) o'zgarmasligi 2-bosqichdagi attempt_questions_guard triggerida.

-- ---------------------------------------------------------------------
-- 4. Teng taqsimot hisoblagichi
-- ---------------------------------------------------------------------
create table public.exam_question_usage (
  exam_id     uuid not null references public.exams (id) on delete cascade,
  question_id uuid not null references public.questions (id) on delete cascade,
  used_count  integer not null default 0 check (used_count >= 0),
  updated_at  timestamptz not null default now(),
  primary key (exam_id, question_id)
);
alter table public.exam_question_usage enable row level security;
revoke all on public.exam_question_usage from anon, authenticated;
grant select on public.exam_question_usage to authenticated;
grant all on public.exam_question_usage to service_role;
create policy exam_question_usage_select on public.exam_question_usage
  for select to authenticated
  using (private.can_manage_exam(exam_id));

-- ---------------------------------------------------------------------
-- 5. Kriptografik tasodif (OS CSPRNG — pgcrypto) va Fisher–Yates
-- ---------------------------------------------------------------------
-- [0, p_max) oralig'ida tekis taqsimlangan butun son. Rejection sampling: modulo og'ishi yo'q.
create function private.crypto_random_int(p_max integer)
returns integer
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_limit bigint;
  v       bigint;
begin
  if p_max is null or p_max < 1 then
    raise exception 'crypto_random_int: p_max >= 1 bo''lishi kerak' using errcode = '22023';
  end if;
  if p_max = 1 then
    return 0;
  end if;
  v_limit := 4294967296 - (4294967296 % p_max);
  loop
    v := ('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint;
    if v < v_limit then
      return (v % p_max)::integer;
    end if;
  end loop;
end;
$$;

-- Fisher–Yates (Durstenfeld): har bir tartib bir xil ehtimollik bilan.
create function private.crypto_shuffle(p_items uuid[])
returns uuid[]
language plpgsql
volatile
set search_path = ''
as $$
declare
  a uuid[] := p_items;
  n integer := coalesce(array_length(p_items, 1), 0);
  i integer;
  j integer;
  t uuid;
begin
  for i in reverse n..2 loop
    j := 1 + private.crypto_random_int(i);
    t := a[i];
    a[i] := a[j];
    a[j] := t;
  end loop;
  return a;
end;
$$;

-- Bankdagi faol savollar: o'chirilmagan va to'g'ri javob kaliti bor.
create function private.bank_active_question_count(p_bank uuid)
returns integer
language sql stable
set search_path = ''
as $$
  select count(*)::integer
  from public.questions q
  where q.bank_id = p_bank and q.deleted_at is null
    and exists (select 1 from public.question_answer_keys k where k.question_id = q.id)
$$;

-- ---------------------------------------------------------------------
-- 6. Generator: urinish (variant) yaratish yoki mavjudini qaytarish
-- ---------------------------------------------------------------------
create function public.start_exam_attempt(p_exam uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := auth.uid();
  e          public.exams%rowtype;
  v_status   public.exam_status;
  v_open     public.exam_attempts%rowtype;
  v_used     integer;
  v_no       integer;
  v_pool     integer;
  v_ids      uuid[];
  v_order    uuid[];
  v_attempt  uuid;
  v_deadline timestamptz;
  v_q        uuid;
  v_pos      integer := 0;
  v_text     text;
  v_type     public.question_type;
  v_opt      uuid[];
  v_options  jsonb;
begin
  if v_uid is null then
    raise exception 'Avtorizatsiya kerak' using errcode = '42501';
  end if;

  select * into e from public.exams where id = p_exam and deleted_at is null;
  -- Faqat shu imtihon tayinlangan o'quvchi (boshqalarga imtihon "yo'q").
  if not found or not private.is_exam_assigned_to_me(p_exam) then
    raise exception 'Imtihon topilmadi' using errcode = 'P0002', hint = 'exam_not_found';
  end if;

  -- Bitta imtihon bo'yicha generatsiya ketma-ket: hisoblagich va poyga holati uchun.
  perform pg_advisory_xact_lock(hashtextextended('edutest:exam-generator:' || p_exam::text, 0));

  -- So'rov paytidagi holat tekshiruvi (cron kutilmaydi).
  v_status := private.exam_effective_status(e.status, e.start_at, e.end_at);
  if v_status <> e.status then
    update public.exams set status = v_status, updated_at = now() where id = p_exam;
  end if;

  -- Ochiq urinish bo'lsa — o'sha variant (qayta yaratilmaydi).
  select * into v_open
  from public.exam_attempts
  where exam_id = p_exam and student_id = v_uid and status = 'in_progress'
  order by attempt_no desc
  limit 1;
  if found then
    if v_open.deadline_at > now() then
      return jsonb_build_object('attemptId', v_open.id, 'attemptNo', v_open.attempt_no,
                                'created', false, 'deadlineAt', v_open.deadline_at);
    end if;
    -- Muddat serverda: o'tib ketgan urinish yopiladi.
    update public.exam_attempts set status = 'expired', updated_at = now() where id = v_open.id;
  end if;

  if v_status <> 'active' then
    raise exception 'Imtihon hozir faol emas' using errcode = 'P0001', hint = 'exam_not_active';
  end if;

  select count(*) into v_used from public.exam_attempts where exam_id = p_exam and student_id = v_uid;
  if v_used >= e.max_attempts then
    raise exception 'Urinishlar soni tugagan' using errcode = 'P0001', hint = 'attempts_exhausted';
  end if;
  v_no := v_used + 1;

  v_pool := private.bank_active_question_count(e.bank_id);
  if v_pool < e.question_count then
    raise exception 'Bankda % ta savol bor, % talab qilinmoqda', v_pool, e.question_count
      using errcode = 'P0001', hint = 'not_enough_questions';
  end if;

  -- Tanlash: (1) shu o'quvchiga oldingi urinishlarda tushmagan savollar ustuvor,
  -- (2) eng kam ishlatilgan savollar, (3) teng holatda kriptografik tasodif.
  select array_agg(s.id) into v_ids
  from (
    select q.id
    from public.questions q
    left join public.exam_question_usage u on u.exam_id = p_exam and u.question_id = q.id
    where q.bank_id = e.bank_id and q.deleted_at is null
      and exists (select 1 from public.question_answer_keys k where k.question_id = q.id)
    order by
      exists (select 1 from public.attempt_questions aq
                join public.exam_attempts t on t.id = aq.attempt_id
               where t.exam_id = p_exam and t.student_id = v_uid and aq.question_id = q.id),
      coalesce(u.used_count, 0),
      private.crypto_random_int(2147483647)
    limit e.question_count
  ) s;

  if e.shuffle_questions then
    v_order := private.crypto_shuffle(v_ids);
  else
    select array_agg(q.id order by q.created_at, q.id) into v_order
    from public.questions q where q.id = any (v_ids);
  end if;

  v_deadline := least(now() + make_interval(mins => e.duration_minutes), e.end_at);
  insert into public.exam_attempts (organization_id, exam_id, student_id, attempt_no, status,
                                    started_at, deadline_at, max_score)
  values (e.organization_id, p_exam, v_uid, v_no, 'in_progress', now(), v_deadline, e.total_points)
  returning id into v_attempt;

  foreach v_q in array v_order loop
    v_pos := v_pos + 1;
    select q.text, q.type into v_text, v_type from public.questions q where q.id = v_q;
    select array_agg(o.id order by o.position) into v_opt
    from public.question_options o where o.question_id = v_q;
    -- To'g'ri/Noto'g'ri tartibi o'zgarmaydi; testda variantlar aralashtiriladi.
    if e.shuffle_options and v_type <> 'true_false' then
      v_opt := private.crypto_shuffle(v_opt);
    end if;
    -- option id — asl identifikator; A/B/C… faqat ko'rsatish yorlig'i. To'g'ri javob yo'q.
    select jsonb_agg(jsonb_build_object('id', o.id, 'position', x.ord, 'label', chr(64 + x.ord::integer),
                                        'text', o.text) order by x.ord)
      into v_options
    from unnest(v_opt) with ordinality as x(id, ord)
    join public.question_options o on o.id = x.id;

    insert into public.attempt_questions (attempt_id, question_id, position, points, snapshot)
    values (v_attempt, v_q, v_pos, e.question_points,
            jsonb_build_object('text', v_text, 'type', v_type, 'points', e.question_points,
                               'options', v_options));

    insert into public.exam_question_usage (exam_id, question_id, used_count)
    values (p_exam, v_q, 1)
    on conflict (exam_id, question_id)
      do update set used_count = public.exam_question_usage.used_count + 1, updated_at = now();
  end loop;

  return jsonb_build_object('attemptId', v_attempt, 'attemptNo', v_no, 'created', true,
                            'deadlineAt', v_deadline);
end;
$$;

comment on function public.start_exam_attempt(uuid) is
  'O''quvchi urinishi: ochiq bo''lsa o''sha variant, aks holda yangi (teng taqsimot, CSPRNG, Fisher–Yates).';

-- ---------------------------------------------------------------------
-- 7. O'qituvchi amallari
-- ---------------------------------------------------------------------
create function private.exam_uuid_array(p jsonb)
returns uuid[]
language sql immutable
set search_path = ''
as $$
  select coalesce(array(select distinct x::uuid from jsonb_array_elements_text(
    case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) x), '{}'::uuid[])
$$;

create function public.save_exam(p_payload jsonb, p_exam uuid default null)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid       uuid := auth.uid();
  v_bank      uuid;
  v_org       uuid;
  v_subject   uuid;
  v_title     text := btrim(coalesce(p_payload ->> 'title', ''));
  v_desc      text := nullif(btrim(coalesce(p_payload ->> 'description', '')), '');
  v_count     integer;
  v_points    numeric;
  v_duration  integer;
  v_attempts  integer;
  v_pass      numeric;
  v_start     timestamptz;
  v_end       timestamptz;
  v_shuffle_q boolean := coalesce((p_payload ->> 'shuffleQuestions')::boolean, true);
  v_shuffle_o boolean := coalesce((p_payload ->> 'shuffleOptions')::boolean, true);
  v_result    text := coalesce(p_payload ->> 'resultVisibility', 'full');
  v_answers   text := coalesce(p_payload ->> 'answersVisibility', 'never');
  v_classes   uuid[] := private.exam_uuid_array(p_payload -> 'classIds');
  v_students  uuid[] := private.exam_uuid_array(p_payload -> 'studentIds');
  v_old       public.exams%rowtype;
  v_status    public.exam_status := 'draft';
  v_available integer;
  v_id        uuid;
  v_x         uuid;
begin
  if v_uid is null then
    raise exception 'Avtorizatsiya kerak' using errcode = '42501';
  end if;

  begin
    v_bank := (p_payload ->> 'bankId')::uuid;
    v_subject := nullif(p_payload ->> 'subjectId', '')::uuid;
    v_count := (p_payload ->> 'questionCount')::integer;
    v_points := (p_payload ->> 'questionPoints')::numeric;
    v_duration := (p_payload ->> 'durationMinutes')::integer;
    v_attempts := coalesce((p_payload ->> 'maxAttempts')::integer, 1);
    v_pass := coalesce((p_payload ->> 'passPercent')::numeric, 0);
    v_start := nullif(p_payload ->> 'startAt', '')::timestamptz;
    v_end := nullif(p_payload ->> 'endAt', '')::timestamptz;
  exception when others then
    raise exception 'Imtihon ma''lumotlari noto''g''ri' using errcode = 'P0001', hint = 'invalid_exam';
  end;

  if char_length(v_title) not between 1 and 200
     or (v_desc is not null and char_length(v_desc) > 2000)
     or v_bank is null
     or v_count is null or v_count not between 1 and 500
     or v_points is null or v_points <= 0 or v_points > 100
     or v_duration is null or v_duration not between 1 and 600
     or v_attempts not between 1 and 10
     or v_pass not between 0 and 100
     or v_result not in ('none', 'percent', 'full')
     or v_answers not in ('never', 'after_submit', 'after_end')
     or (v_start is not null and v_end is not null and v_end <= v_start) then
    raise exception 'Imtihon ma''lumotlari noto''g''ri' using errcode = 'P0001', hint = 'invalid_exam';
  end if;

  if not private.can_manage_bank(v_bank) then
    raise exception 'Bank topilmadi' using errcode = 'P0001', hint = 'bank_forbidden';
  end if;
  select organization_id into v_org from public.question_banks where id = v_bank;

  -- Bankdagi faol savollar >= N, aks holda bloklanadi.
  v_available := private.bank_active_question_count(v_bank);
  if v_available < v_count then
    raise exception 'Bankda % ta savol bor, % talab qilinmoqda', v_available, v_count
      using errcode = 'P0001', hint = 'not_enough_questions',
            detail = jsonb_build_object('available', v_available, 'required', v_count)::text;
  end if;

  if p_exam is not null then
    select * into v_old from public.exams where id = p_exam and deleted_at is null;
    if not found or not private.can_manage_exam(p_exam) then
      raise exception 'Imtihon topilmadi' using errcode = 'P0001', hint = 'exam_not_found';
    end if;
    v_status := private.exam_effective_status(v_old.status, v_old.start_at, v_old.end_at);
    if v_status in ('completed', 'archived') then
      raise exception 'Yakunlangan yoki arxivdagi imtihonni tahrirlab bo''lmaydi'
        using errcode = 'P0001', hint = 'exam_locked';
    end if;
    if v_status in ('scheduled', 'active') then
      if v_start is null or v_end is null then
        raise exception 'Rejalashtirilgan imtihon uchun boshlanish va tugash vaqti kerak'
          using errcode = 'P0001', hint = 'window_required';
      end if;
      if v_end <= now() then
        raise exception 'Tugash vaqti hozirgi vaqtdan keyin bo''lishi kerak'
          using errcode = 'P0001', hint = 'window_past';
      end if;
    end if;
  end if;

  -- Biriktirish: faqat o'zi boshqaradigan sinflar va ko'ra oladigan o'quvchilar.
  foreach v_x in array v_classes loop
    if not private.can_manage_class(v_x)
       or not exists (select 1 from public.classes c where c.id = v_x and c.organization_id = v_org) then
      raise exception 'Sinf topilmadi' using errcode = 'P0001', hint = 'class_forbidden';
    end if;
  end loop;
  foreach v_x in array v_students loop
    if not private.can_view_student(v_x)
       or not exists (select 1 from public.organization_members m
                       where m.user_id = v_x and m.organization_id = v_org and m.role = 'student') then
      raise exception 'O''quvchi topilmadi' using errcode = 'P0001', hint = 'student_forbidden';
    end if;
  end loop;

  if p_exam is null then
    -- id oldindan: INSERT ... RETURNING exams SELECT siyosatiga uriladi (yangi qator shu so'rovda ko'rinmaydi).
    v_id := gen_random_uuid();
    insert into public.exams (id, organization_id, bank_id, subject_id, created_by, title, description,
      status, duration_minutes, start_at, end_at, question_count, question_points, max_attempts,
      shuffle_questions, shuffle_options, pass_percent, result_visibility, answers_visibility)
    values (v_id, v_org, v_bank, v_subject, v_uid, v_title, v_desc, 'draft', v_duration, v_start, v_end,
      v_count, v_points, v_attempts, v_shuffle_q, v_shuffle_o, v_pass, v_result, v_answers);
  else
    v_id := p_exam;
    update public.exams
       set bank_id = v_bank, subject_id = v_subject, title = v_title, description = v_desc,
           duration_minutes = v_duration, start_at = v_start, end_at = v_end,
           question_count = v_count, question_points = v_points, max_attempts = v_attempts,
           shuffle_questions = v_shuffle_q, shuffle_options = v_shuffle_o, pass_percent = v_pass,
           result_visibility = v_result, answers_visibility = v_answers, updated_at = now()
     where id = p_exam;
  end if;

  -- Faol imtihondan sinf/o'quvchini olib tashlab bo'lmaydi (faqat qo'shish).
  if v_status = 'active' and exists (
       select 1 from public.exam_assignments a
        where a.exam_id = v_id
          and ((a.class_id is not null and not a.class_id = any (v_classes))
               or (a.student_id is not null and not a.student_id = any (v_students)))) then
    raise exception 'Faol imtihondan sinf yoki o''quvchini olib tashlab bo''lmaydi'
      using errcode = 'P0001', hint = 'exam_locked';
  end if;

  delete from public.exam_assignments a
   where a.exam_id = v_id
     and ((a.class_id is not null and not a.class_id = any (v_classes))
          or (a.student_id is not null and not a.student_id = any (v_students)));
  insert into public.exam_assignments (exam_id, class_id)
  select v_id, c from unnest(v_classes) c
  on conflict (exam_id, class_id) where class_id is not null do nothing;
  insert into public.exam_assignments (exam_id, student_id)
  select v_id, s from unnest(v_students) s
  on conflict (exam_id, student_id) where student_id is not null do nothing;

  return v_id;
end;
$$;

create function public.set_exam_status(p_exam uuid, p_action text)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  e         public.exams%rowtype;
  v_status  public.exam_status;
  v_new     public.exam_status;
  v_avail   integer;
begin
  select * into e from public.exams where id = p_exam and deleted_at is null;
  if not found or not private.can_manage_exam(p_exam) then
    raise exception 'Imtihon topilmadi' using errcode = 'P0001', hint = 'exam_not_found';
  end if;
  v_status := private.exam_effective_status(e.status, e.start_at, e.end_at);

  if p_action = 'publish' then
    if e.status <> 'draft' then
      raise exception 'Faqat qoralamani e''lon qilish mumkin' using errcode = 'P0001', hint = 'invalid_transition';
    end if;
    if e.start_at is null or e.end_at is null then
      raise exception 'Boshlanish va tugash vaqtini kiriting' using errcode = 'P0001', hint = 'window_required';
    end if;
    if e.end_at <= now() then
      raise exception 'Tugash vaqti hozirgi vaqtdan keyin bo''lishi kerak' using errcode = 'P0001', hint = 'window_past';
    end if;
    if not exists (select 1 from public.exam_assignments a where a.exam_id = p_exam) then
      raise exception 'Kamida bitta sinf yoki o''quvchini biriktiring' using errcode = 'P0001', hint = 'no_assignees';
    end if;
    v_avail := private.bank_active_question_count(e.bank_id);
    if v_avail < e.question_count then
      raise exception 'Bankda % ta savol bor, % talab qilinmoqda', v_avail, e.question_count
        using errcode = 'P0001', hint = 'not_enough_questions';
    end if;
    v_new := private.exam_effective_status('scheduled', e.start_at, e.end_at);
  elsif p_action = 'unpublish' then
    if v_status <> 'scheduled' or exists (select 1 from public.exam_attempts t where t.exam_id = p_exam) then
      raise exception 'Faqat boshlanmagan imtihonni qoralamaga qaytarish mumkin'
        using errcode = 'P0001', hint = 'invalid_transition';
    end if;
    v_new := 'draft';
  elsif p_action = 'archive' then
    if v_status not in ('draft', 'completed') then
      raise exception 'Faqat qoralama yoki yakunlangan imtihonni arxivlash mumkin'
        using errcode = 'P0001', hint = 'invalid_transition';
    end if;
    v_new := 'archived';
  else
    raise exception 'Noma''lum amal' using errcode = 'P0001', hint = 'invalid_transition';
  end if;

  update public.exams set status = v_new, updated_at = now() where id = p_exam;
  return v_new::text;
end;
$$;

create function public.copy_exam(p_exam uuid)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  e     public.exams%rowtype;
  v_new uuid;
begin
  select * into e from public.exams where id = p_exam and deleted_at is null;
  if not found or not private.can_manage_exam(p_exam) then
    raise exception 'Imtihon topilmadi' using errcode = 'P0001', hint = 'exam_not_found';
  end if;
  if not private.can_manage_bank(e.bank_id) then
    raise exception 'Imtihon banki o''chirilgan' using errcode = 'P0001', hint = 'bank_forbidden';
  end if;

  v_new := gen_random_uuid();  -- RETURNING'siz (yuqoridagi sabab)
  insert into public.exams (id, organization_id, bank_id, subject_id, created_by, title, description,
    status, duration_minutes, start_at, end_at, question_count, question_points, max_attempts,
    shuffle_questions, shuffle_options, pass_percent, result_visibility, answers_visibility,
    selection_rules, copied_from)
  values (v_new, e.organization_id, e.bank_id, e.subject_id, (select auth.uid()),
    left(e.title, 191) || ' (nusxa)', e.description, 'draft', e.duration_minutes, null, null,
    e.question_count, e.question_points, e.max_attempts, e.shuffle_questions, e.shuffle_options,
    e.pass_percent, e.result_visibility, e.answers_visibility, e.selection_rules, p_exam);

  insert into public.exam_assignments (exam_id, class_id, student_id)
  select v_new, a.class_id, a.student_id
  from public.exam_assignments a
  where a.exam_id = p_exam
    and (a.class_id is null or private.can_manage_class(a.class_id))
    and (a.student_id is null or private.can_view_student(a.student_id));

  return v_new;
end;
$$;

-- Soft delete RLS orqali emas (SELECT siyosati o'chirilganni yashiradi) — definer, tekshiruv bilan.
create function public.soft_delete_exam(p_exam uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.exams%rowtype;
begin
  select * into e from public.exams where id = p_exam;
  if not found or (e.deleted_at is null and not private.can_manage_exam(p_exam)) then
    raise exception 'Imtihon topilmadi' using errcode = 'P0001', hint = 'exam_not_found';
  end if;
  if e.deleted_at is not null then
    return false; -- idempotent
  end if;
  if e.status <> 'draft' or exists (select 1 from public.exam_attempts t where t.exam_id = p_exam) then
    raise exception 'Faqat qoralamani o''chirish mumkin (boshqasini arxivlang)'
      using errcode = 'P0001', hint = 'exam_not_draft';
  end if;
  update public.exams set deleted_at = now(), updated_at = now() where id = p_exam;
  return true;
end;
$$;

-- ---------------------------------------------------------------------
-- 8. O'qish (RLS ostida)
-- ---------------------------------------------------------------------
create function public.list_exams(
  p_status text default null,
  p_search text default null,
  p_limit integer default 20,
  p_offset integer default 0)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with base as (
    select e.*, private.exam_effective_status(e.status, e.start_at, e.end_at) as eff
    from public.exams e
    where e.deleted_at is null and private.can_manage_exam(e.id)
      and (nullif(btrim(p_search), '') is null
           or position(lower(btrim(p_search)) in lower(e.title)) > 0)
  ),
  filtered as (
    select * from base where p_status is null or eff::text = p_status
  ),
  page as (
    select * from filtered
    order by case when eff in ('active', 'scheduled') then 0 else 1 end,
             coalesce(start_at, created_at) desc, id
    limit least(greatest(coalesce(p_limit, 20), 1), 100)
    offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from filtered),
    'counts', (select coalesce(jsonb_object_agg(s, n), '{}'::jsonb)
                 from (select eff::text as s, count(*) as n from base group by eff) c),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'title', p.title, 'status', p.eff, 'startAt', p.start_at, 'endAt', p.end_at,
        'durationMinutes', p.duration_minutes, 'questionCount', p.question_count,
        'totalPoints', p.total_points,
        'bankTitle', (select b.title from public.question_banks b where b.id = p.bank_id),
        'classes', coalesce((select jsonb_agg(c.name order by c.name)
                               from public.exam_assignments a join public.classes c on c.id = a.class_id
                              where a.exam_id = p.id), '[]'::jsonb),
        'studentCount', (select count(*) from public.exam_assignments a
                          where a.exam_id = p.id and a.student_id is not null),
        'attempts', (select count(*) from public.exam_attempts t where t.exam_id = p.id)
      ) order by case when p.eff in ('active', 'scheduled') then 0 else 1 end,
                 coalesce(p.start_at, p.created_at) desc, p.id)
      from page p), '[]'::jsonb)
  )
$$;

create function public.get_exam(p_exam uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select case when e.id is null then null else jsonb_build_object(
    'id', e.id, 'title', e.title, 'description', e.description,
    'status', private.exam_effective_status(e.status, e.start_at, e.end_at),
    'storedStatus', e.status,
    'bankId', e.bank_id,
    'bankTitle', (select b.title from public.question_banks b where b.id = e.bank_id),
    'bankAvailable', private.bank_active_question_count(e.bank_id),
    'subjectId', e.subject_id,
    'subjectName', (select s.name from public.subjects s where s.id = e.subject_id),
    'questionCount', e.question_count, 'questionPoints', e.question_points,
    'totalPoints', e.total_points, 'durationMinutes', e.duration_minutes,
    'startAt', e.start_at, 'endAt', e.end_at, 'maxAttempts', e.max_attempts,
    'shuffleQuestions', e.shuffle_questions, 'shuffleOptions', e.shuffle_options,
    'passPercent', e.pass_percent, 'resultVisibility', e.result_visibility,
    'answersVisibility', e.answers_visibility, 'copiedFrom', e.copied_from,
    'createdAt', e.created_at, 'updatedAt', e.updated_at,
    'classes', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name,
               'studentCount', (select count(*) from public.class_students cs where cs.class_id = c.id))
             order by c.name)
      from public.exam_assignments a join public.classes c on c.id = a.class_id
      where a.exam_id = e.id), '[]'::jsonb),
    'students', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'fullName', p.full_name, 'login', p.login)
             order by p.full_name)
      from public.exam_assignments a join public.profiles p on p.id = a.student_id
      where a.exam_id = e.id), '[]'::jsonb),
    'assignedStudents', (
      select count(distinct sid) from (
        select a.student_id as sid from public.exam_assignments a
         where a.exam_id = e.id and a.student_id is not null
        union all
        select cs.student_id from public.exam_assignments a
          join public.class_students cs on cs.class_id = a.class_id
         where a.exam_id = e.id) x),
    'stats', jsonb_build_object(
      'attempts', (select count(*) from public.exam_attempts t where t.exam_id = e.id),
      'students', (select count(distinct t.student_id) from public.exam_attempts t where t.exam_id = e.id),
      'questionsUsed', (select count(*) from public.exam_question_usage u where u.exam_id = e.id),
      'minUsed', (select min(u.used_count) from public.exam_question_usage u where u.exam_id = e.id),
      'maxUsed', (select max(u.used_count) from public.exam_question_usage u where u.exam_id = e.id))
  ) end
  from (select 1) one
  left join public.exams e on e.id = p_exam and e.deleted_at is null and private.can_manage_exam(e.id)
$$;

create function public.exam_form_options()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'banks', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'title', b.title, 'subjectId', b.subject_id,
               'available', private.bank_active_question_count(b.id)) order by b.title)
      from public.question_banks b
      where b.deleted_at is null and private.can_manage_bank(b.id)), '[]'::jsonb),
    'subjects', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.name)
      from public.subjects s where s.deleted_at is null), '[]'::jsonb),
    'classes', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'academicYear', c.academic_year,
               'studentIds', coalesce((select jsonb_agg(cs.student_id) from public.class_students cs
                                        where cs.class_id = c.id), '[]'::jsonb))
             order by c.name)
      from public.classes c
      where c.deleted_at is null and private.can_manage_class(c.id)), '[]'::jsonb),
    'students', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'fullName', p.full_name, 'login', p.login)
             order by p.full_name)
      from public.profiles p
      join public.organization_members m on m.user_id = p.id and m.organization_id = p.organization_id
      where m.role = 'student' and p.deleted_at is null and private.can_view_student(p.id)), '[]'::jsonb)
  )
$$;

-- ---------------------------------------------------------------------
-- 9. Dashboardlar: holat so'rov paytida hisoblanadi (cron kutilmaydi)
-- ---------------------------------------------------------------------
-- (dashboard_teacher — 20261208, dashboard_student — 20261207 dagi oxirgi variant; farqi faqat
--  e.status o'rniga effective status)
create or replace function public.dashboard_teacher()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with
  my_classes as (
    select c.id, c.name from public.classes c where c.deleted_at is null
  ),
  my_students as (
    select distinct cs.student_id
    from public.class_students cs
    join my_classes mc on mc.id = cs.class_id
    join public.profiles s on s.id = cs.student_id and s.deleted_at is null
  ),
  my_exams as (
    select e.id, e.title, private.exam_effective_status(e.status, e.start_at, e.end_at) as status, e.start_at, e.end_at, e.created_at
    from public.exams e where e.deleted_at is null
  ),
  my_results as (
    select r.exam_id, r.student_id, r.percent, r.graded_at
    from public.exam_results r join my_exams me on me.id = r.exam_id
  ),
  exam_avgs as (
    select me.id, me.title, coalesce(me.end_at, me.start_at, me.created_at) as at,
           round(avg(r.percent), 1) as avg_percent, count(*) as results
    from my_exams me join my_results r on r.exam_id = me.id
    group by me.id, me.title, at
  ),
  class_avgs as (
    select mc.name, round(avg(r.percent), 1) as avg_percent, count(*) as results
    from my_classes mc
    join public.class_students cs on cs.class_id = mc.id
    join my_results r on r.student_id = cs.student_id
    group by mc.id, mc.name
  ),
  top as (
    select p.full_name, round(avg(r.percent), 1) as avg_percent, count(*) as exams
    from my_results r join public.profiles p on p.id = r.student_id
    group by p.id, p.full_name
    order by avg_percent desc, exams desc, p.full_name
    limit 5
  )
  select jsonb_build_object(
    'stats', jsonb_build_object(
      'students',        (select count(*) from my_students),
      'classes',         (select count(*) from my_classes),
      'banks',           (select count(*) from public.question_banks b where b.deleted_at is null),
      'exams',           (select count(*) from my_exams),
      'activeExams',     (select count(*) from my_exams where status = 'active'),
      'completedExams',  (select count(*) from my_exams where status = 'completed'),
      'averagePercent',  (select round(avg(percent), 1) from my_results),
      'results',         (select count(*) from my_results)
    ),
    'examAverages', coalesce((
      select jsonb_agg(jsonb_build_object('title', title, 'avgPercent', avg_percent, 'results', results) order by at desc)
      from (select * from exam_avgs order by at desc limit 8) x), '[]'::jsonb),
    'classAverages', coalesce((
      select jsonb_agg(jsonb_build_object('name', name, 'avgPercent', avg_percent, 'results', results) order by name)
      from class_avgs), '[]'::jsonb),
    'topStudents', coalesce((
      select jsonb_agg(jsonb_build_object('fullName', full_name, 'avgPercent', avg_percent, 'exams', exams)
                       order by avg_percent desc, exams desc, full_name)
      from top), '[]'::jsonb),
    'trend', coalesce((
      select jsonb_agg(jsonb_build_object('title', title, 'date', at, 'avgPercent', avg_percent) order by at)
      from (select * from exam_avgs order by at desc limit 10) x), '[]'::jsonb)
  )
$$;

create or replace function public.dashboard_student()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with
  me as (
    select p.id, p.full_name, p.login from public.profiles p where p.id = (select auth.uid())
  ),
  my_exams as (
    select e.id, e.title, private.exam_effective_status(e.status, e.start_at, e.end_at) as status, e.start_at, e.end_at, e.duration_minutes,
           e.question_count, e.max_attempts, e.show_results,
           (select count(*) from public.exam_attempts t
             where t.exam_id = e.id and t.student_id = (select auth.uid())) as attempts_used,
           (select t.id from public.exam_attempts t
             where t.exam_id = e.id and t.student_id = (select auth.uid()) and t.status = 'in_progress'
             order by t.attempt_no desc limit 1) as open_attempt_id
    from public.exams e
    where e.deleted_at is null
  )
  select jsonb_build_object(
    'profile', (select jsonb_build_object('fullName', full_name, 'login', login) from me),
    'classes', coalesce((select jsonb_agg(c.name order by c.name) from public.classes c), '[]'::jsonb),
    'exams', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'title', title, 'status', status, 'startAt', start_at, 'endAt', end_at,
        'durationMinutes', duration_minutes, 'questionCount', question_count,
        'maxAttempts', max_attempts, 'attemptsUsed', attempts_used,
        'hasOpenAttempt', open_attempt_id is not null,
        'canStart', status = 'active'
                    and start_at <= now() and end_at > now()
                    and (open_attempt_id is not null or attempts_used < max_attempts)
      ) order by start_at nulls last)
      from my_exams
      where status in ('scheduled', 'active')), '[]'::jsonb),
    'history', coalesce((
      select jsonb_agg(h order by (h ->> 'submittedAt') desc nulls last)
      from (
        select jsonb_build_object(
          'examId', e.id, 'title', e.title, 'attemptNo', t.attempt_no, 'status', t.status,
          'submittedAt', coalesce(t.submitted_at, t.deadline_at),
          -- natija faqat ko'rsatishga ruxsat bo'lsa (aks holda RLS exam_results ni qaytarmaydi)
          'percent', r.percent, 'score', r.score, 'maxScore', r.max_score, 'passed', r.passed
        ) as h
        from public.exam_attempts t
        join public.exams e on e.id = t.exam_id
        left join public.exam_results r on r.attempt_id = t.id
        where t.student_id = (select auth.uid()) and t.status <> 'in_progress'
      ) x), '[]'::jsonb)
  )
$$;

-- ---------------------------------------------------------------------
-- 10. Huquqlar
-- ---------------------------------------------------------------------
revoke all on function private.exams_sync_show_results() from public, anon;
revoke all on function private.exam_effective_status(public.exam_status, timestamptz, timestamptz) from public, anon;
revoke all on function private.exams_guard_locked() from public, anon;
revoke all on function private.crypto_random_int(integer) from public, anon;
revoke all on function private.crypto_shuffle(uuid[]) from public, anon;
revoke all on function private.bank_active_question_count(uuid) from public, anon;
revoke all on function private.exam_uuid_array(jsonb) from public, anon;
grant execute on function private.exam_effective_status(public.exam_status, timestamptz, timestamptz)
  to authenticated, service_role;
grant execute on function private.crypto_random_int(integer) to authenticated, service_role;
grant execute on function private.crypto_shuffle(uuid[]) to authenticated, service_role;
grant execute on function private.bank_active_question_count(uuid) to authenticated, service_role;
grant execute on function private.exam_uuid_array(jsonb) to authenticated, service_role;

revoke all on function public.sync_exam_statuses(uuid) from public, anon;
revoke all on function public.start_exam_attempt(uuid) from public, anon;
revoke all on function public.save_exam(jsonb, uuid) from public, anon;
revoke all on function public.set_exam_status(uuid, text) from public, anon;
revoke all on function public.copy_exam(uuid) from public, anon;
revoke all on function public.soft_delete_exam(uuid) from public, anon;
revoke all on function public.list_exams(text, text, integer, integer) from public, anon;
revoke all on function public.get_exam(uuid) from public, anon;
revoke all on function public.exam_form_options() from public, anon;
grant execute on function public.sync_exam_statuses(uuid) to authenticated, service_role;
grant execute on function public.start_exam_attempt(uuid) to authenticated, service_role;
grant execute on function public.save_exam(jsonb, uuid) to authenticated, service_role;
grant execute on function public.set_exam_status(uuid, text) to authenticated, service_role;
grant execute on function public.copy_exam(uuid) to authenticated, service_role;
grant execute on function public.soft_delete_exam(uuid) to authenticated, service_role;
grant execute on function public.list_exams(text, text, integer, integer) to authenticated, service_role;
grant execute on function public.get_exam(uuid) to authenticated, service_role;
grant execute on function public.exam_form_options() to authenticated, service_role;

notify pgrst, 'reload schema';
