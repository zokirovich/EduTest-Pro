-- =====================================================================
-- EduTest Pro — 7-bosqich: o'quvchi imtihon oynasi (server tomoni)
--
--   * Vaqt serverda: deadline = min(started_at + davomiylik, exam.end_at) (start_exam_attempt).
--     Muddat o'tgach har qanday chaqiriq urinishni AVTO-TOPSHIRADI va baholaydi; cron ham shunday.
--   * Javob saqlash: save_answer(attempt_question, option, client_seq, idempotency_key)
--     — eskirgan client_seq e'tiborsiz, takroriy kalit "duplicate", muddatdan keyin "time_up".
--   * Heartbeat: ikki qurilma/oynadan ishlashni aniqlaydi (ogohlantirish + jurnal).
--   * Anti-cheat (o'qituvchi yoqadi): oyna/tab almashish jurnali, faqat natijada belgi.
--   * O'quvchiga qaytadigan hamma narsa oq ro'yxat bilan quriladi: to'g'ri javob, kalit yoki
--     baholash ustunlari hech qachon qaytmaydi.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Ustunlar va hodisalar jurnali
-- ---------------------------------------------------------------------
alter table public.exams
  add column anti_cheat boolean not null default false;
comment on column public.exams.anti_cheat is
  'Yoqilsa o''quvchining oyna/tab almashtirishi jurnalga yoziladi (faqat natijada belgi, bloklamaydi).';

alter table public.exam_attempts
  add column active_session    text check (char_length(active_session) between 8 and 64),
  add column session_seen_at   timestamptz,
  add column other_session_at  timestamptz,
  add column last_heartbeat_at timestamptz,
  add column focus_lost_count  integer not null default 0 check (focus_lost_count >= 0),
  add column auto_submitted    boolean not null default false;

alter table public.student_answers
  add column client_seq      bigint not null default 0 check (client_seq >= 0),
  add column idempotency_key uuid;

create table public.attempt_events (
  id              uuid primary key default gen_random_uuid(),
  attempt_id      uuid not null references public.exam_attempts (id) on delete cascade,
  type            text not null check (type in ('focus_lost', 'session_conflict', 'submit', 'auto_submit')),
  idempotency_key uuid unique,
  client_at       timestamptz,
  created_at      timestamptz not null default now()
);
create index attempt_events_attempt_idx on public.attempt_events (attempt_id, created_at);

alter table public.attempt_events enable row level security;
revoke all on public.attempt_events from anon, authenticated;
grant select on public.attempt_events to authenticated;
grant all on public.attempt_events to service_role;
-- O'quvchi o'z hodisalarini ham ko'rmaydi; faqat imtihonni boshqaruvchi o'qituvchi/admin.
create policy attempt_events_select on public.attempt_events
  for select to authenticated
  using (exists (select 1 from public.exam_attempts t
                  where t.id = attempt_id and private.can_manage_exam(t.exam_id)));

-- Yangi ustunlar: o'qituvchi natija belgilari uchun; sessiya identifikatori hech kimga berilmaydi.
grant select (focus_lost_count, auto_submitted) on public.exam_attempts to authenticated;

-- ---------------------------------------------------------------------
-- 2. Yakunlash (topshirish + baholash) — bitta joyda
-- ---------------------------------------------------------------------
create function private.finalize_attempt(p_attempt uuid, p_auto boolean)
returns void
language plpgsql
set search_path = ''
as $$
begin
  update public.exam_attempts
     set status = 'submitted',
         submitted_at = least(now(), deadline_at),
         auto_submitted = p_auto,
         updated_at = now()
   where id = p_attempt and status = 'in_progress';
  if found then
    insert into public.attempt_events (attempt_id, type)
    values (p_attempt, case when p_auto then 'auto_submit' else 'submit' end);
  end if;
  -- Ball faqat serverda: kalit bilan solishtirish (idempotent).
  perform public.grade_attempt(p_attempt);
end;
$$;

-- O'quvchining o'z urinishi (qulf bilan). Begona urinish "topilmadi" — mavjudligi ham oshkor qilinmaydi.
create function private.lock_my_attempt(p_attempt uuid)
returns public.exam_attempts
language plpgsql
set search_path = ''
as $$
declare
  v public.exam_attempts%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Avtorizatsiya kerak' using errcode = '42501', hint = 'unauthenticated';
  end if;
  select * into v from public.exam_attempts
   where id = p_attempt and student_id = auth.uid()
   for update;
  if not found then
    raise exception 'Urinish topilmadi' using errcode = 'P0002', hint = 'attempt_not_found';
  end if;
  -- Muddat o'tgan bo'lsa — darhol avto-topshirish (har qanday so'rovda).
  if v.status = 'in_progress' and now() >= v.deadline_at then
    perform private.finalize_attempt(v.id, true);
    select * into v from public.exam_attempts where id = p_attempt;
  end if;
  return v;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. O'quvchi RPC'lari
-- ---------------------------------------------------------------------

-- Imtihon oynasi holati. Savollar faqat ochiq urinishda; har maydon oq ro'yxat bilan.
create function public.get_attempt_state(p_attempt uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v      public.exam_attempts%rowtype;
  e      public.exams%rowtype;
  v_open boolean;
  v_res  jsonb := null;
begin
  v := private.lock_my_attempt(p_attempt);
  select * into e from public.exams where id = v.exam_id;
  v_open := v.status = 'in_progress';

  if not v_open and private.can_see_own_result(e.id) and e.result_visibility <> 'none' then
    select jsonb_build_object(
             'score', r.score, 'maxScore', r.max_score, 'percent', r.percent, 'passed', r.passed,
             'correct', case when e.result_visibility = 'full' then r.correct_count end,
             'wrong', case when e.result_visibility = 'full' then r.wrong_count end,
             'unanswered', case when e.result_visibility = 'full' then r.unanswered_count end)
      into v_res
    from public.exam_results r where r.attempt_id = v.id;
  end if;

  return jsonb_build_object(
    'attemptId', v.id,
    'examId', e.id,
    'examTitle', e.title,
    'studentName', (select p.full_name from public.profiles p where p.id = v.student_id),
    'attemptNo', v.attempt_no,
    'status', case when v_open then 'in_progress' else 'submitted' end,
    'autoSubmitted', v.auto_submitted,
    'startedAt', v.started_at,
    'deadlineAt', v.deadline_at,
    'submittedAt', v.submitted_at,
    'serverNow', clock_timestamp(),
    'antiCheat', e.anti_cheat,
    'questionCount', (select count(*) from public.attempt_questions aq where aq.attempt_id = v.id),
    'result', v_res,
    'questions', case when v_open then coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', aq.id,
               'position', aq.position,
               'type', aq.snapshot ->> 'type',
               'text', aq.snapshot ->> 'text',
               'points', aq.points,
               'options', (select coalesce(jsonb_agg(jsonb_build_object(
                                     'id', o ->> 'id', 'label', o ->> 'label', 'text', o ->> 'text')
                                   order by (o ->> 'position')::integer), '[]'::jsonb)
                             from jsonb_array_elements(aq.snapshot -> 'options') o))
             order by aq.position)
      from public.attempt_questions aq where aq.attempt_id = v.id), '[]'::jsonb)
      else '[]'::jsonb end,
    'answers', case when v_open then coalesce((
      select jsonb_agg(jsonb_build_object('attemptQuestionId', sa.attempt_question_id,
                                          'optionId', sa.selected_option_id,
                                          'clientSeq', sa.client_seq))
      from public.student_answers sa where sa.attempt_id = v.id), '[]'::jsonb)
      else '[]'::jsonb end
  );
end;
$$;

-- Javob saqlash. Natija: saved | duplicate | stale | time_up (urinish avto-topshirildi).
create function public.save_answer(
  p_attempt_question uuid, p_option uuid, p_client_seq bigint, p_idempotency_key uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_aq  public.attempt_questions%rowtype;
  v     public.exam_attempts%rowtype;
  v_sa  public.student_answers%rowtype;
begin
  if p_client_seq is null or p_client_seq <= 0 or p_idempotency_key is null then
    raise exception 'Noto''g''ri so''rov' using errcode = 'P0001', hint = 'invalid_input';
  end if;
  select * into v_aq from public.attempt_questions where id = p_attempt_question;
  if not found then
    raise exception 'Savol topilmadi' using errcode = 'P0002', hint = 'attempt_not_found';
  end if;
  v := private.lock_my_attempt(v_aq.attempt_id);  -- egalik + qulf (shu urinish bo'yicha ketma-ket)

  if v.status <> 'in_progress' then
    -- Vaqt tugaganda lock_my_attempt urinishni hozirgina topshirgan bo'lishi mumkin.
    return jsonb_build_object('status', case when v.auto_submitted then 'time_up' else 'closed' end,
                              'serverNow', clock_timestamp());
  end if;

  if p_option is not null and not exists (
       select 1 from jsonb_array_elements(v_aq.snapshot -> 'options') o where o ->> 'id' = p_option::text) then
    raise exception 'Variant bu savolga tegishli emas' using errcode = 'P0001', hint = 'invalid_option';
  end if;

  select * into v_sa from public.student_answers where attempt_question_id = p_attempt_question;
  if found then
    if v_sa.idempotency_key = p_idempotency_key then
      return jsonb_build_object('status', 'duplicate', 'optionId', v_sa.selected_option_id,
                                'clientSeq', v_sa.client_seq, 'serverNow', clock_timestamp());
    end if;
    if v_sa.client_seq >= p_client_seq then
      return jsonb_build_object('status', 'stale', 'optionId', v_sa.selected_option_id,
                                'clientSeq', v_sa.client_seq, 'serverNow', clock_timestamp());
    end if;
    update public.student_answers
       set selected_option_id = p_option, client_seq = p_client_seq, idempotency_key = p_idempotency_key
     where id = v_sa.id;
  else
    insert into public.student_answers (attempt_id, attempt_question_id, selected_option_id,
                                        client_seq, idempotency_key)
    values (v.id, p_attempt_question, p_option, p_client_seq, p_idempotency_key);
  end if;

  return jsonb_build_object('status', 'saved', 'optionId', p_option, 'clientSeq', p_client_seq,
                            'serverNow', clock_timestamp());
end;
$$;

-- Heartbeat: vaqt sinxroni + ikki qurilma/oynadan ishlashni aniqlash (45 s ichida boshqa sessiya).
create function public.attempt_heartbeat(p_attempt uuid, p_session text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v          public.exam_attempts%rowtype;
  v_conflict boolean := false;
  c_window   constant interval := interval '45 seconds';
begin
  if p_session is null or char_length(p_session) not between 8 and 64 then
    raise exception 'Noto''g''ri so''rov' using errcode = 'P0001', hint = 'invalid_input';
  end if;
  v := private.lock_my_attempt(p_attempt);

  if v.status = 'in_progress' then
    if v.active_session is null or v.active_session = p_session
       or v.session_seen_at is null or v.session_seen_at < now() - c_window then
      -- Shu sessiya faol (yoki eskisi uzilgan — o'rnini egallaydi).
      update public.exam_attempts
         set active_session = p_session, session_seen_at = now(), last_heartbeat_at = now()
       where id = v.id;
      v_conflict := v.active_session = p_session
                    and v.other_session_at is not null and v.other_session_at > now() - c_window;
    else
      -- Boshqa qurilma/oyna hozir faol: ikkalasi ham ogohlantiriladi, birinchi marta jurnalga yoziladi.
      if v.other_session_at is null or v.other_session_at < now() - c_window then
        insert into public.attempt_events (attempt_id, type) values (v.id, 'session_conflict');
      end if;
      update public.exam_attempts
         set other_session_at = now(), last_heartbeat_at = now()
       where id = v.id;
      v_conflict := true;
    end if;
  end if;

  return jsonb_build_object(
    'status', case when v.status = 'in_progress' then 'in_progress' else 'submitted' end,
    'deadlineAt', v.deadline_at,
    'serverNow', clock_timestamp(),
    'conflict', v_conflict);
end;
$$;

-- Topshirish (idempotent). Muddatdan keyin chaqirilsa ham — avto-topshirilgan deb belgilanadi.
create function public.submit_attempt(p_attempt uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.exam_attempts%rowtype;
  v_already boolean;
begin
  v := private.lock_my_attempt(p_attempt);
  v_already := v.status <> 'in_progress';
  if not v_already then
    perform private.finalize_attempt(v.id, false);
    select * into v from public.exam_attempts where id = p_attempt;
  end if;
  return jsonb_build_object('status', 'submitted', 'alreadySubmitted', v_already,
                            'autoSubmitted', v.auto_submitted, 'submittedAt', v.submitted_at);
end;
$$;

-- Anti-cheat hodisasi (faqat o'qituvchi yoqqan imtihonda va ochiq urinishda; kalit bo'yicha bir marta).
create function public.log_attempt_event(
  p_attempt uuid, p_type text, p_idempotency_key uuid, p_client_at timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v      public.exam_attempts%rowtype;
  v_anti boolean;
  v_n    integer;
begin
  if p_type is distinct from 'focus_lost' or p_idempotency_key is null then
    raise exception 'Noto''g''ri so''rov' using errcode = 'P0001', hint = 'invalid_input';
  end if;
  v := private.lock_my_attempt(p_attempt);
  select e.anti_cheat into v_anti from public.exams e where e.id = v.exam_id;
  if not v_anti or v.status <> 'in_progress' then
    return jsonb_build_object('logged', false);
  end if;

  insert into public.attempt_events (attempt_id, type, idempotency_key, client_at)
  values (v.id, p_type, p_idempotency_key,
          -- mijoz vaqti faqat ma'lumot uchun; server vaqtidan uzoq bo'lsa e'tiborsiz
          case when p_client_at between now() - interval '1 day' and now() + interval '5 minutes'
               then p_client_at end)
  on conflict (idempotency_key) do nothing;
  get diagnostics v_n = row_count;
  if v_n > 0 then
    update public.exam_attempts set focus_lost_count = focus_lost_count + 1 where id = v.id;
  end if;
  return jsonb_build_object('logged', v_n > 0);
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Mavjud funksiyalar yangilanadi
-- ---------------------------------------------------------------------
create or replace function public.save_exam(p_payload jsonb, p_exam uuid default null)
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
  v_anti      boolean := coalesce((p_payload ->> 'antiCheat')::boolean, false);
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
      shuffle_questions, shuffle_options, pass_percent, result_visibility, answers_visibility, anti_cheat)
    values (v_id, v_org, v_bank, v_subject, v_uid, v_title, v_desc, 'draft', v_duration, v_start, v_end,
      v_count, v_points, v_attempts, v_shuffle_q, v_shuffle_o, v_pass, v_result, v_answers, v_anti);
  else
    v_id := p_exam;
    update public.exams
       set bank_id = v_bank, subject_id = v_subject, title = v_title, description = v_desc,
           duration_minutes = v_duration, start_at = v_start, end_at = v_end,
           question_count = v_count, question_points = v_points, max_attempts = v_attempts,
           shuffle_questions = v_shuffle_q, shuffle_options = v_shuffle_o, pass_percent = v_pass,
           result_visibility = v_result, answers_visibility = v_answers, anti_cheat = v_anti,
           updated_at = now()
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
create or replace function public.start_exam_attempt(p_exam uuid)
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
    -- Muddat serverda: o'tib ketgan urinish avtomatik topshiriladi va baholanadi.
    perform private.finalize_attempt(v_open.id, true);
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
create or replace function public.sync_exam_statuses(p_exam uuid default null)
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

  -- Muddati o'tgan ochiq urinishlar (o'quvchi brauzerni yopib ketgan bo'lsa ham) avto-topshiriladi.
  perform private.finalize_attempt(t.id, true)
  from public.exam_attempts t
  where t.status = 'in_progress' and t.deadline_at <= now()
    and (p_exam is null or t.exam_id = p_exam);
  return v_n;
end;
$$;
create or replace function public.get_exam(p_exam uuid)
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
    'antiCheat', e.anti_cheat,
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
      'maxUsed', (select max(u.used_count) from public.exam_question_usage u where u.exam_id = e.id),
      'inProgress', (select count(*) from public.exam_attempts t
                      where t.exam_id = e.id and t.status = 'in_progress' and t.deadline_at > now()),
      'finished', (select count(*) from public.exam_attempts t
                    where t.exam_id = e.id and t.status in ('submitted', 'graded', 'expired')),
      'autoSubmitted', (select count(*) from public.exam_attempts t where t.exam_id = e.id and t.auto_submitted),
      'focusFlagged', (select count(*) from public.exam_attempts t
                        where t.exam_id = e.id and t.focus_lost_count > 0))
  ) end
  from (select 1) one
  left join public.exams e on e.id = p_exam and e.deleted_at is null and private.can_manage_exam(e.id)
$$;

-- ---------------------------------------------------------------------
-- 5. Huquqlar
-- ---------------------------------------------------------------------
revoke all on function private.finalize_attempt(uuid, boolean) from public, anon, authenticated;
revoke all on function private.lock_my_attempt(uuid) from public, anon, authenticated;

revoke all on function public.get_attempt_state(uuid) from public, anon;
revoke all on function public.save_answer(uuid, uuid, bigint, uuid) from public, anon;
revoke all on function public.attempt_heartbeat(uuid, text) from public, anon;
revoke all on function public.submit_attempt(uuid) from public, anon;
revoke all on function public.log_attempt_event(uuid, text, uuid, timestamptz) from public, anon;
grant execute on function public.get_attempt_state(uuid) to authenticated, service_role;
grant execute on function public.save_answer(uuid, uuid, bigint, uuid) to authenticated, service_role;
grant execute on function public.attempt_heartbeat(uuid, text) to authenticated, service_role;
grant execute on function public.submit_attempt(uuid) to authenticated, service_role;
grant execute on function public.log_attempt_event(uuid, text, uuid, timestamptz) to authenticated, service_role;

notify pgrst, 'reload schema';
