-- =====================================================================
-- EduTest Pro — 3-bosqich: dashboard ma'lumotlari va natija ko'rinishi qoidasi
--
--   * dashboard_teacher() / dashboard_student(): SECURITY INVOKER — RLS to'liq amal qiladi,
--     ya'ni o'qituvchi faqat o'z sinf/bank/imtihon ma'lumotini, o'quvchi faqat o'zinikini oladi.
--   * exams.show_results qoidasi endi bazada majburiy: 'never' yoki 'after_end' (oyna tugamagan)
--     bo'lsa o'quvchi ballini/to'g'ri-noto'g'rini ko'ra olmaydi (exam_results, student_answers,
--     exam_attempts.score).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. O'quvchi o'z natijasini ko'ra oladimi?
-- ---------------------------------------------------------------------
create function private.can_see_own_result(p_exam uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.exams e
    where e.id = p_exam
      and (
        e.show_results = 'after_submit'
        or (e.show_results = 'after_end' and e.end_at is not null and now() > e.end_at)
      )
  )
$$;

create function private.can_view_own_answers(p_attempt uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.exam_attempts t
    where t.id = p_attempt
      and t.student_id = (select auth.uid())
      and (t.status = 'in_progress' or private.can_see_own_result(t.exam_id))
  )
$$;

revoke all on function private.can_see_own_result(uuid) from public, anon;
revoke all on function private.can_view_own_answers(uuid) from public, anon;
grant execute on function private.can_see_own_result(uuid) to authenticated, service_role;
grant execute on function private.can_view_own_answers(uuid) to authenticated, service_role;

drop policy if exists exam_results_select on public.exam_results;
create policy exam_results_select on public.exam_results
  for select to authenticated
  using (
    private.can_manage_exam(exam_id)
    or (student_id = (select auth.uid()) and private.can_see_own_result(exam_id))
  );

drop policy if exists student_answers_select on public.student_answers;
create policy student_answers_select on public.student_answers
  for select to authenticated
  using (
    private.can_view_own_answers(attempt_id)
    or exists (
      select 1 from public.exam_attempts t
      where t.id = attempt_id and private.can_manage_exam(t.exam_id)
    )
  );

-- exam_attempts.score / max_score — mijozga umuman berilmaydi (natijalar exam_results orqali).
revoke select on public.exam_attempts from authenticated;
grant select (
  id, organization_id, exam_id, student_id, attempt_no, status,
  started_at, deadline_at, submitted_at, created_at, updated_at
) on public.exam_attempts to authenticated;

-- ---------------------------------------------------------------------
-- 2. O'qituvchi dashboardi (RLS ostida: o'qituvchi — o'ziniki, admin/owner — tashkilot)
-- ---------------------------------------------------------------------
create function public.dashboard_teacher()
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
    select distinct cs.student_id from public.class_students cs join my_classes mc on mc.id = cs.class_id
  ),
  my_exams as (
    select e.id, e.title, e.status, e.start_at, e.end_at, e.created_at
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

-- ---------------------------------------------------------------------
-- 3. O'quvchi dashboardi (RLS ostida: faqat o'ziniki)
-- ---------------------------------------------------------------------
create function public.dashboard_student()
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
    select e.id, e.title, e.status, e.start_at, e.end_at, e.duration_minutes,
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

revoke all on function public.dashboard_teacher() from public, anon;
revoke all on function public.dashboard_student() from public, anon;
grant execute on function public.dashboard_teacher() to authenticated, service_role;
grant execute on function public.dashboard_student() to authenticated, service_role;

comment on function public.dashboard_teacher() is
  'O''qituvchi/admin dashboardi. SECURITY INVOKER — faqat RLS ruxsat bergan ma''lumot.';
comment on function public.dashboard_student() is
  'O''quvchi dashboardi. SECURITY INVOKER — faqat o''zining ma''lumoti; natija show_results qoidasiga bo''ysunadi.';
