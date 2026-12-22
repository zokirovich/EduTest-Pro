-- =====================================================================
-- EduTest Pro — 9-bosqich: natijalar paneli, analitika, bildirishnomalar
--
--   * attempt_questions.time_spent_seconds — savolga sarflangan vaqt (taxminiy, faqat ko'rsatish
--     uchun; ballga ta'sir qilmaydi). Mijoz heartbeat bilan JAMI soniyalarni yuboradi, server
--     MAX bilan saqlaydi (takror yuborish xavfsiz) va urinishdagi haqiqiy o'tgan vaqtdan oshirmaydi.
--   * teacher_results — server-side sahifalash, qidiruv, filter (sinf, imtihon, holat), saralash,
--     min/max/o'rtacha. Faqat o'qituvchi boshqaradigan imtihonlar (admin — tashkilot).
--   * teacher_attempt_detail — har savol: matn, o'quvchi javobi, to'g'ri javob, natija, vaqt.
--   * exam_item_analysis — qiyinlik (p), diskriminatsiya (yuqori/past 27%), distraktorlar.
--   * notifications — in-app bildirishnomalar: o'qituvchiga "imtihon yakunlandi",
--     o'quvchiga "imtihon eslatmasi" (boshlanishidan ≤ 60 daqiqa oldin). Takrorlanmaydi.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Savolga sarflangan vaqt
-- ---------------------------------------------------------------------
alter table public.attempt_questions
  add column time_spent_seconds integer not null default 0
    constraint attempt_questions_time_spent_check check (time_spent_seconds >= 0);

comment on column public.attempt_questions.time_spent_seconds is
  'Savol ekranda ko''ringan taxminiy vaqt (soniya). Faqat analitika; ballga ta''sir qilmaydi.';

-- Eski (2 argumentli) heartbeat o'rniga: p_dwell — {"<attempt_question_id>": jami_soniya, ...}.
-- Standart qiymat tufayli eski mijozlar (p_attempt, p_session) ham ishlayveradi.
drop function public.attempt_heartbeat(uuid, text);

create function public.attempt_heartbeat(p_attempt uuid, p_session text, p_dwell jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v          public.exam_attempts%rowtype;
  v_conflict boolean := false;
  v_cap      integer;
  c_window   constant interval := interval '45 seconds';
begin
  if p_session is null or char_length(p_session) not between 8 and 64 then
    raise exception 'Noto''g''ri so''rov' using errcode = 'P0001', hint = 'invalid_input';
  end if;
  if p_dwell is not null and (jsonb_typeof(p_dwell) <> 'object'
                              or (select count(*) from jsonb_object_keys(p_dwell)) > 500) then
    raise exception 'Noto''g''ri so''rov' using errcode = 'P0001', hint = 'invalid_input';
  end if;
  v := private.lock_my_attempt(p_attempt);

  if v.status = 'in_progress' then
    if v.active_session is null or v.active_session = p_session
       or v.session_seen_at is null or v.session_seen_at < now() - c_window then
      update public.exam_attempts
         set active_session = p_session, session_seen_at = now(), last_heartbeat_at = now()
       where id = v.id;
      v_conflict := v.active_session = p_session
                    and v.other_session_at is not null and v.other_session_at > now() - c_window;
    else
      if v.other_session_at is null or v.other_session_at < now() - c_window then
        insert into public.attempt_events (attempt_id, type) values (v.id, 'session_conflict');
      end if;
      update public.exam_attempts
         set other_session_at = now(), last_heartbeat_at = now()
       where id = v.id;
      v_conflict := true;
    end if;

    -- Savol vaqtlari: faqat o'sadi (MAX), urinish boshlanganidan beri o'tgan vaqtdan oshmaydi.
    if p_dwell is not null then
      v_cap := greatest(0, ceil(extract(epoch from (least(clock_timestamp(), v.deadline_at) - v.started_at))))::integer;
      update public.attempt_questions aq
         set time_spent_seconds = greatest(aq.time_spent_seconds,
                                           least(floor((d.value #>> '{}')::numeric), v_cap)::integer)
        from jsonb_each(p_dwell) d
       where aq.attempt_id = v.id
         and aq.id::text = d.key
         and jsonb_typeof(d.value) = 'number'
         and (d.value #>> '{}')::numeric >= 0;
    end if;
  end if;

  return jsonb_build_object(
    'status', case when v.status = 'in_progress' then 'in_progress' else 'submitted' end,
    'deadlineAt', v.deadline_at,
    'serverNow', clock_timestamp(),
    'conflict', v_conflict);
end;
$$;

-- ---------------------------------------------------------------------
-- 2. Natijalar ro'yxati (o'qituvchi)
-- ---------------------------------------------------------------------
-- O'quvchining shu imtihonga tegishli sinfi (imtihon biriktirilgan sinf ustun; bo'lmasa birinchisi).
create function private.student_class_for_exam(p_student uuid, p_exam uuid)
returns table (class_id uuid, class_name text)
language sql stable security definer
set search_path = ''
as $$
  select c.id, c.name
    from public.class_students cs
    join public.classes c on c.id = cs.class_id and c.deleted_at is null
   where cs.student_id = p_student
   order by exists (select 1 from public.exam_assignments a
                     where a.exam_id = p_exam and a.class_id = c.id) desc, c.name
   limit 1
$$;

-- p_params: { q, classId, examId, status: all|passed|failed|expired,
--             sort: n|student|class|exam|correct|wrong|unanswered|score|percent|time|submitted,
--             dir: asc|desc, page (1..), pageSize (1..1000) }
-- Noto'g'ri qiymatlar standartga tushiriladi (xato emas) — URL qo'lda o'zgartirilsa ham sahifa ochiladi.
create function public.teacher_results(p_params jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c_uuid   constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  p        jsonb := coalesce(p_params, '{}'::jsonb);
  v_q      text := nullif(left(btrim(coalesce(p ->> 'q', '')), 100), '');
  v_class  uuid;
  v_exam   uuid;
  v_status text := coalesce(p ->> 'status', 'all');
  v_sort   text := coalesce(p ->> 'sort', 'submitted');
  v_dir    text := coalesce(p ->> 'dir', 'desc');
  v_page   integer := 1;
  v_size   integer := 20;
  v_out    jsonb;
begin
  if (select auth.uid()) is null then
    raise exception 'Avtorizatsiya talab qilinadi' using errcode = '42501', hint = 'unauthenticated';
  end if;
  if jsonb_typeof(p) <> 'object' then
    raise exception 'Noto''g''ri so''rov' using errcode = 'P0001', hint = 'invalid_input';
  end if;
  if p ->> 'classId' ~ c_uuid then v_class := (p ->> 'classId')::uuid; end if;
  if p ->> 'examId' ~ c_uuid then v_exam := (p ->> 'examId')::uuid; end if;
  if v_status not in ('all', 'passed', 'failed', 'expired') then v_status := 'all'; end if;
  if v_sort not in ('n', 'student', 'class', 'exam', 'correct', 'wrong', 'unanswered', 'score',
                    'percent', 'time', 'submitted') then v_sort := 'submitted'; end if;
  if v_dir not in ('asc', 'desc') then v_dir := 'desc'; end if;
  if p ->> 'page' ~ '^\d{1,6}$' then v_page := greatest(1, (p ->> 'page')::integer); end if;
  if p ->> 'pageSize' ~ '^\d{1,4}$' then v_size := least(1000, greatest(1, (p ->> 'pageSize')::integer)); end if;

  with my_exams as (
    select e.id, e.title
      from public.exams e
     where e.deleted_at is null
       and (v_exam is null or e.id = v_exam)
       and private.can_manage_exam(e.id)
  ),
  base as (
    select r.attempt_id, r.student_id, r.exam_id, me.title as exam_title, t.attempt_no,
           p2.first_name, p2.last_name, p2.full_name, p2.login,
           cl.class_id, cl.class_name,
           r.correct_count, r.wrong_count, r.unanswered_count, r.total_count,
           r.score, r.max_score, r.percent, r.passed, r.auto_submitted,
           r.time_spent_seconds, r.submitted_at
      from public.exam_results r
      join my_exams me on me.id = r.exam_id
      join public.exam_attempts t on t.id = r.attempt_id
      join public.profiles p2 on p2.id = r.student_id
      left join lateral private.student_class_for_exam(r.student_id, r.exam_id) cl on true
     where (v_q is null
            or position(lower(v_q) in lower(concat_ws(' ', p2.full_name, p2.login, p2.first_name, p2.last_name))) > 0)
       and (v_class is null or exists (select 1 from public.class_students cs
                                        where cs.student_id = r.student_id and cs.class_id = v_class))
       and (v_status = 'all'
            or (v_status = 'passed' and r.passed)
            or (v_status = 'failed' and not r.passed)
            or (v_status = 'expired' and r.auto_submitted))
  ),
  keyed as (
    select b.*,
           case v_sort
             when 'correct' then b.correct_count::numeric
             when 'wrong' then b.wrong_count::numeric
             when 'unanswered' then b.unanswered_count::numeric
             when 'score' then b.score
             when 'percent' then b.percent
             when 'time' then b.time_spent_seconds::numeric
             when 'submitted' then extract(epoch from b.submitted_at)::numeric
             when 'n' then extract(epoch from b.submitted_at)::numeric
           end as sk_num,
           case v_sort
             when 'student' then lower(coalesce(b.last_name || ' ' || b.first_name, b.full_name))
             when 'class' then lower(b.class_name)
             when 'exam' then lower(b.exam_title)
           end as sk_txt
      from base b
  ),
  ordered as (
    select k.*,
           row_number() over (order by
             case when v_dir = 'asc' then k.sk_num end asc nulls last,
             case when v_dir = 'desc' then k.sk_num end desc nulls last,
             case when v_dir = 'asc' then k.sk_txt end asc nulls last,
             case when v_dir = 'desc' then k.sk_txt end desc nulls last,
             k.submitted_at desc, k.attempt_id) as ord
      from keyed k
  )
  select jsonb_build_object(
    'page', v_page,
    'pageSize', v_size,
    'sort', v_sort,
    'dir', v_dir,
    'total', (select count(*) from base),
    'stats', (select jsonb_build_object(
                'count', count(*),
                'passed', count(*) filter (where b.passed),
                'minScore', min(b.score), 'maxScore', max(b.score), 'avgScore', round(avg(b.score), 2),
                'minPercent', min(b.percent), 'maxPercent', max(b.percent), 'avgPercent', round(avg(b.percent), 2),
                'avgTimeSeconds', round(avg(b.time_spent_seconds)))
                from base b),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
               'n', o.ord,
               'attemptId', o.attempt_id, 'studentId', o.student_id, 'examId', o.exam_id,
               'firstName', o.first_name, 'lastName', o.last_name, 'fullName', o.full_name, 'login', o.login,
               'classId', o.class_id, 'className', o.class_name, 'examTitle', o.exam_title,
               'attemptNo', o.attempt_no,
               'correct', o.correct_count, 'wrong', o.wrong_count, 'unanswered', o.unanswered_count,
               'total', o.total_count, 'score', o.score, 'maxScore', o.max_score, 'percent', o.percent,
               'passed', o.passed, 'autoSubmitted', o.auto_submitted,
               'timeSpentSeconds', o.time_spent_seconds, 'submittedAt', o.submitted_at)
             order by o.ord)
        from ordered o
       where o.ord > (v_page - 1)::bigint * v_size and o.ord <= v_page::bigint * v_size), '[]'::jsonb)
  ) into v_out;
  return v_out;
end;
$$;

-- Filtr variantlari: o'qituvchi boshqaradigan imtihonlar va sinflar.
create function public.teacher_results_filters()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'exams', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title, 'status', e.status)
                                        order by e.created_at desc)
                         from public.exams e
                        where e.deleted_at is null and private.can_manage_exam(e.id)), '[]'::jsonb),
    'classes', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name,
                                                             'academicYear', c.academic_year)
                                          order by c.name, c.academic_year)
                           from public.classes c
                          where c.deleted_at is null and private.can_manage_class(c.id)), '[]'::jsonb))
  where (select auth.uid()) is not null
$$;

-- ---------------------------------------------------------------------
-- 3. Bitta urinish — batafsil (o'qituvchi)
-- ---------------------------------------------------------------------
create function public.teacher_attempt_detail(p_attempt uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  t  public.exam_attempts%rowtype;
  e  public.exams%rowtype;
  st public.profiles%rowtype;
begin
  select * into t from public.exam_attempts where id = p_attempt;
  if not found or not private.can_manage_exam(t.exam_id) then
    raise exception 'Urinish topilmadi' using errcode = 'P0002', hint = 'attempt_not_found';
  end if;
  select * into e from public.exams where id = t.exam_id;
  select * into st from public.profiles where id = t.student_id;

  return jsonb_build_object(
    'attemptId', t.id, 'attemptNo', t.attempt_no, 'status', t.status,
    'startedAt', t.started_at, 'deadlineAt', t.deadline_at, 'submittedAt', t.submitted_at,
    'autoSubmitted', t.auto_submitted, 'focusLostCount', t.focus_lost_count, 'antiCheat', e.anti_cheat,
    'examId', e.id, 'examTitle', e.title,
    'studentId', st.id, 'firstName', st.first_name, 'lastName', st.last_name,
    'fullName', st.full_name, 'login', st.login,
    'className', (select cl.class_name from private.student_class_for_exam(st.id, e.id) cl),
    'result', (select jsonb_build_object(
                 'score', r.score, 'maxScore', r.max_score, 'percent', r.percent, 'passed', r.passed,
                 'correct', r.correct_count, 'wrong', r.wrong_count, 'unanswered', r.unanswered_count,
                 'total', r.total_count, 'timeSpentSeconds', r.time_spent_seconds)
                 from public.exam_results r where r.attempt_id = t.id),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'position', aq.position,
               'questionId', aq.question_id,
               'text', aq.snapshot ->> 'text',
               'points', aq.points,
               'options', (select coalesce(jsonb_agg(jsonb_build_object(
                                     'id', o ->> 'id', 'label', o ->> 'label', 'text', o ->> 'text')
                                   order by (o ->> 'position')::integer), '[]'::jsonb)
                             from jsonb_array_elements(aq.snapshot -> 'options') o),
               'selectedOptionId', sa.selected_option_id,
               'correctOptionId', k.correct_option_id,
               'isCorrect', sa.is_correct,
               'awardedPoints', sa.awarded_points,
               'answeredAt', sa.answered_at,
               'timeSpentSeconds', aq.time_spent_seconds,
               'explanation', k.explanation)
             order by aq.position)
        from public.attempt_questions aq
        left join public.student_answers sa on sa.attempt_question_id = aq.id
        left join public.question_answer_keys k on k.question_id = aq.question_id
       where aq.attempt_id = t.id), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Item analysis (savollar tahlili)
-- ---------------------------------------------------------------------
-- Qiyinlik p = to'g'ri javoblar / savolni olganlar. Diskriminatsiya D = p(yuqori 27%) − p(past 27%),
-- guruhlar urinish foizi bo'yicha. Distraktor: har variantni tanlaganlar (jami, yuqori, past).
-- Variant harflari bankdagi tartib bo'yicha (o'quvchilarda variantlar aralashtirilgan bo'ladi).
create function public.exam_item_analysis(p_exam uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_title text;
  v_n     integer;
  v_k     integer;
  v_out   jsonb;
begin
  if not private.can_manage_exam(p_exam) then
    raise exception 'Imtihon topilmadi' using errcode = 'P0002', hint = 'exam_not_found';
  end if;
  select e.title into v_title from public.exams e where e.id = p_exam;
  select count(*) into v_n from public.exam_results r where r.exam_id = p_exam;
  v_k := case when v_n >= 2 then greatest(1, round(v_n * 0.27))::integer else 0 end;

  with att as (
    select r.attempt_id, r.percent,
           row_number() over (order by r.percent desc, r.score desc, r.attempt_id) as rk_desc,
           row_number() over (order by r.percent asc, r.score asc, r.attempt_id desc) as rk_asc
      from public.exam_results r
     where r.exam_id = p_exam
  ),
  resp as (
    select aq.question_id, aq.snapshot, aq.time_spent_seconds, sa.selected_option_id,
           coalesce(sa.is_correct, false) as ok,
           a.rk_desc <= v_k as up,
           a.rk_asc <= v_k as low
      from att a
      join public.attempt_questions aq on aq.attempt_id = a.attempt_id
      left join public.student_answers sa on sa.attempt_question_id = aq.id
  ),
  q as (
    select r.question_id,
           (array_agg(r.snapshot ->> 'text'))[1] as text,
           count(*) as n_resp,
           count(*) filter (where r.ok) as n_ok,
           count(*) filter (where r.selected_option_id is null) as n_none,
           count(*) filter (where r.up) as n_up,
           count(*) filter (where r.up and r.ok) as ok_up,
           count(*) filter (where r.low) as n_low,
           count(*) filter (where r.low and r.ok) as ok_low,
           round(avg(r.time_spent_seconds)) as avg_time
      from resp r
     group by r.question_id
  )
  select jsonb_build_object(
    'examId', p_exam,
    'examTitle', v_title,
    'attempts', v_n,
    'groupSize', v_k,
    'avgPercent', (select round(avg(r.percent), 2) from public.exam_results r where r.exam_id = p_exam),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'questionId', q.question_id,
               'text', q.text,
               'responses', q.n_resp,
               'correct', q.n_ok,
               'unanswered', q.n_none,
               'difficulty', round(q.n_ok::numeric / q.n_resp, 3),
               'discrimination', case when q.n_up > 0 and q.n_low > 0
                                      then round(q.ok_up::numeric / q.n_up - q.ok_low::numeric / q.n_low, 3) end,
               'upperCount', q.n_up,
               'lowerCount', q.n_low,
               'avgTimeSeconds', q.avg_time,
               'correctOptionId', k.correct_option_id,
               'options', (
                 select coalesce(jsonb_agg(jsonb_build_object(
                          'id', o.id,
                          'label', chr(64 + o.position),
                          'text', o.text,
                          'count', (select count(*) from resp r where r.question_id = q.question_id
                                                                   and r.selected_option_id = o.id),
                          'upper', (select count(*) from resp r where r.question_id = q.question_id
                                                                   and r.selected_option_id = o.id and r.up),
                          'lower', (select count(*) from resp r where r.question_id = q.question_id
                                                                   and r.selected_option_id = o.id and r.low))
                        order by o.position), '[]'::jsonb)
                   from public.question_options o
                  where o.question_id = q.question_id))
             order by q.n_ok::numeric / q.n_resp, q.text)
        from q
        left join public.question_answer_keys k on k.question_id = q.question_id), '[]'::jsonb)
  ) into v_out;
  return v_out;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. In-app bildirishnomalar
-- ---------------------------------------------------------------------
-- Jadval 1-migratsiyada yaratilgan (RLS: faqat o'ziniki; yangilash — faqat read_at ustuni).
-- Qo'shiladi: havola (ilova ichidagi yo'l) va takrorlanmaslik kaliti.
alter table public.notifications
  add column link text
    constraint notifications_link_check check (link is null or link ~ '^/[A-Za-z0-9/_?=&-]*$'),
  add column dedupe_key text
    constraint notifications_dedupe_key_check check (dedupe_key is null or char_length(dedupe_key) between 1 and 200);
create unique index notifications_user_dedupe_key
  on public.notifications (user_id, dedupe_key) where dedupe_key is not null;
create index notifications_user_created_idx on public.notifications (user_id, created_at desc);

comment on column public.notifications.dedupe_key is
  'Bir xil hodisa uchun bitta bildirishnoma (masalan exam_completed:<exam_id>).';

-- O'qituvchi: imtihon yakunlanganda (holat 'completed' ga o'tganda) — bir marta.
create function private.notify_exam_completed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'completed' and old.status is distinct from 'completed' and new.deleted_at is null then
    insert into public.notifications (organization_id, user_id, type, title, body, link, dedupe_key)
    values (new.organization_id, new.created_by, 'exam_completed', 'Imtihon yakunlandi',
            format('«%s» imtihoni yakunlandi. Natijalar va savollar tahlilini ko''rishingiz mumkin.',
                   left(new.title, 200)),
            '/teacher/results?exam=' || new.id::text,
            'exam_completed:' || new.id::text)
    on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;
  end if;
  return new;
end;
$$;

create trigger exams_notify_completed
  after update of status on public.exams
  for each row execute function private.notify_exam_completed();

-- O'quvchi: imtihon boshlanishidan ≤ 60 daqiqa oldin (cron har daqiqada chaqiradi) — bir marta.
create function private.send_exam_reminders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  insert into public.notifications (organization_id, user_id, type, title, body, link, dedupe_key)
  select distinct on (s.sid, e.id)
         e.organization_id, s.sid, 'exam_reminder', 'Imtihon eslatmasi',
         format('«%s» imtihoni %s da boshlanadi (Toshkent vaqti).', left(e.title, 200),
                to_char(e.start_at at time zone 'Asia/Tashkent', 'DD.MM.YYYY HH24:MI')),
         '/student/exams/' || e.id::text,
         'exam_reminder:' || e.id::text
    from public.exams e
    cross join lateral (
      select a.student_id as sid from public.exam_assignments a
       where a.exam_id = e.id and a.student_id is not null
      union
      select cs.student_id from public.exam_assignments a
        join public.class_students cs on cs.class_id = a.class_id
       where a.exam_id = e.id
    ) s
    join public.profiles pr on pr.id = s.sid and pr.is_active and pr.deleted_at is null
   where e.deleted_at is null
     and e.status = 'scheduled'
     and e.start_at > now()
     and e.start_at <= now() + interval '60 minutes'
  on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- O'qilgan deb belgilash: faqat o'ziniki. p_ids null — hammasi.
create function public.mark_notifications_read(p_ids uuid[] default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  if (select auth.uid()) is null then
    raise exception 'Avtorizatsiya talab qilinadi' using errcode = '42501', hint = 'unauthenticated';
  end if;
  if p_ids is not null and cardinality(p_ids) > 200 then
    raise exception 'Noto''g''ri so''rov' using errcode = 'P0001', hint = 'invalid_input';
  end if;
  update public.notifications n
     set read_at = now()
   where n.user_id = (select auth.uid())
     and n.read_at is null
     and (p_ids is null or n.id = any (p_ids));
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- Cron: holatlar → muddati o'tgan urinishlar → eslatmalar.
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
  perform public.expire_overdue_attempts(p_exam);
  if p_exam is null then
    perform private.send_exam_reminders();
  end if;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Huquqlar
-- ---------------------------------------------------------------------
revoke all on function public.attempt_heartbeat(uuid, text, jsonb) from public, anon;
grant execute on function public.attempt_heartbeat(uuid, text, jsonb) to authenticated, service_role;

revoke all on function private.student_class_for_exam(uuid, uuid) from public, anon, authenticated;
revoke all on function private.notify_exam_completed() from public, anon, authenticated;
revoke all on function private.send_exam_reminders() from public, anon, authenticated;

revoke all on function public.teacher_results(jsonb) from public, anon;
revoke all on function public.teacher_results_filters() from public, anon;
revoke all on function public.teacher_attempt_detail(uuid) from public, anon;
revoke all on function public.exam_item_analysis(uuid) from public, anon;
revoke all on function public.mark_notifications_read(uuid[]) from public, anon;
grant execute on function public.teacher_results(jsonb) to authenticated, service_role;
grant execute on function public.teacher_results_filters() to authenticated, service_role;
grant execute on function public.teacher_attempt_detail(uuid) to authenticated, service_role;
grant execute on function public.exam_item_analysis(uuid) to authenticated, service_role;
grant execute on function public.mark_notifications_read(uuid[]) to authenticated, service_role;

notify pgrst, 'reload schema';
