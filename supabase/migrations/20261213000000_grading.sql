-- =====================================================================
-- EduTest Pro — 8-bosqich: avtomatik baholash (faqat server)
--
--   * grade_attempt: bitta tranzaksiya, urinish FOR UPDATE bilan qulflanadi, idempotent
--     (ikkinchi chaqiriq mavjud natijani qaytaradi, qayta hisoblamaydi).
--   * Hisob faqat SNAPSHOT (attempt_questions: savol bali, variantlar) + question_answer_keys
--     asosida. Snapshot'da bo'lmagan variant hech qachon to'g'ri hisoblanmaydi.
--   * exam_results: jami, to'g'ri, xato, javobsiz, maks. ball, olingan ball, foiz
--     (maks. 0 bo'lsa 0 — nolga bo'lish yo'q), sarflangan vaqt, topshirilgan vaqt.
--   * Muddati o'tgan ochiq urinishlar cron (sync_exam_statuses → expire_overdue_attempts)
--     orqali 'expired' qilinadi va darhol baholanadi.
--   * Ishlatilayotgan savolning kaliti/variantlarini to'g'ridan-to'g'ri o'zgartirish taqiqlanadi
--     (aks holda eski urinishlar boshqa kalit bilan baholanib qolardi).
--   * O'quvchiga ko'rib chiqish (get_attempt_review) imtihon sozlamalariga bo'ysunadi:
--     natija none/percent/full; to'g'ri javoblar never/after_submit/after_end.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. exam_results: yangi ko'rsatkichlar
-- ---------------------------------------------------------------------
alter table public.exam_results
  add column total_count        integer,
  add column time_spent_seconds integer,
  add column submitted_at       timestamptz,
  add column auto_submitted     boolean not null default false;

-- Mavjud natijalar urinishdan to'ldiriladi.
update public.exam_results r
   set total_count = r.correct_count + r.wrong_count + r.unanswered_count,
       submitted_at = coalesce(t.submitted_at, r.graded_at),
       time_spent_seconds = greatest(0, floor(extract(epoch from
         (least(coalesce(t.submitted_at, r.graded_at), t.deadline_at) - t.started_at)))::integer),
       auto_submitted = t.auto_submitted
  from public.exam_attempts t
 where t.id = r.attempt_id;

alter table public.exam_results
  alter column total_count set not null,
  alter column time_spent_seconds set not null,
  alter column submitted_at set not null,
  add constraint exam_results_total_check check (total_count >= 0),
  add constraint exam_results_counts_sum check (correct_count + wrong_count + unanswered_count = total_count),
  add constraint exam_results_time_spent_check check (time_spent_seconds >= 0);

comment on column public.exam_results.score is 'Olingan ball (earned points) — faqat serverda hisoblanadi.';
comment on column public.exam_results.max_score is 'Maksimal ball (snapshot''dagi savol ballari yig''indisi).';
comment on column public.exam_results.percent is 'score / max_score * 100 (max_score = 0 bo''lsa 0).';
comment on column public.exam_results.time_spent_seconds is 'Sarflangan vaqt: min(topshirilgan, deadline) − boshlangan.';
comment on column public.exam_results.auto_submitted is 'Vaqt tugagani uchun server tomonidan yopilgan (expired).';

-- ---------------------------------------------------------------------
-- 2. Baholash
-- ---------------------------------------------------------------------
create or replace function public.grade_attempt(p_attempt_id uuid)
returns public.exam_results
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempt   public.exam_attempts%rowtype;
  v_pass      numeric;
  v_result    public.exam_results%rowtype;
  v_max       numeric(8, 2);
  v_score     numeric(8, 2);
  v_total     integer;
  v_correct   integer;
  v_answered  integer;
  v_percent   numeric(5, 2);
  v_submitted timestamptz;
begin
  -- Bir vaqtda ikki marta baholanmasligi uchun qulf (ikkinchi chaqiriq shu yerda kutadi).
  select * into v_attempt from public.exam_attempts where id = p_attempt_id for update;
  if not found then
    raise exception 'Urinish topilmadi' using errcode = 'P0002', hint = 'attempt_not_found';
  end if;

  -- Idempotent: allaqachon baholangan bo'lsa mavjud natija qaytadi (qayta hisoblanmaydi).
  if v_attempt.status = 'graded' then
    select * into v_result from public.exam_results where attempt_id = p_attempt_id;
    if found then
      return v_result;
    end if;
  end if;

  if v_attempt.status = 'in_progress' then
    if now() < v_attempt.deadline_at then
      raise exception 'Urinish hali yakunlanmagan' using errcode = '55000', hint = 'attempt_open';
    end if;
    -- Muddat o'tgan: server yopadi (expired), keyin baholanadi.
    v_attempt.status := 'expired';
    v_attempt.auto_submitted := true;
    update public.exam_attempts
       set status = 'expired', auto_submitted = true,
           submitted_at = coalesce(submitted_at, deadline_at), updated_at = now()
     where id = p_attempt_id;
    insert into public.attempt_events (attempt_id, type) values (p_attempt_id, 'auto_submit');
  end if;

  -- Topshirilgan vaqt hech qachon deadline'dan keyin bo'lmaydi.
  v_submitted := least(coalesce(v_attempt.submitted_at, now()), v_attempt.deadline_at);
  select e.pass_percent into v_pass from public.exams e where e.id = v_attempt.exam_id;

  -- Har bir javob: variant SNAPSHOT'da bo'lishi va kalitga teng bo'lishi shart.
  -- Ball snapshot'dagi savol balidan olinadi (savol keyin o'zgartirilsa ham ta'sir qilmaydi).
  update public.student_answers sa
     set is_correct = g.ok,
         awarded_points = case when g.ok then g.points else 0 end,
         updated_at = now()
    from (
      select aq.id as aq_id, aq.points,
             coalesce(sa2.selected_option_id is not null
                      and k.correct_option_id is not null
                      and sa2.selected_option_id = k.correct_option_id
                      and exists (select 1 from jsonb_array_elements(aq.snapshot -> 'options') o
                                   where o ->> 'id' = sa2.selected_option_id::text), false) as ok
        from public.attempt_questions aq
        join public.student_answers sa2 on sa2.attempt_question_id = aq.id
        left join public.question_answer_keys k on k.question_id = aq.question_id
       where aq.attempt_id = p_attempt_id
    ) g
   where sa.attempt_question_id = g.aq_id;

  select coalesce(sum(aq.points), 0), count(*)
    into v_max, v_total
    from public.attempt_questions aq
   where aq.attempt_id = p_attempt_id;

  select coalesce(sum(sa.awarded_points), 0),
         count(*) filter (where sa.is_correct),
         count(*) filter (where sa.selected_option_id is not null)
    into v_score, v_correct, v_answered
    from public.student_answers sa
    join public.attempt_questions aq on aq.id = sa.attempt_question_id
   where aq.attempt_id = p_attempt_id;

  -- Nolga bo'lishdan himoya.
  v_percent := case when v_max > 0 then round(v_score * 100 / v_max, 2) else 0 end;

  insert into public.exam_results (
    organization_id, attempt_id, exam_id, student_id, score, max_score, percent,
    correct_count, wrong_count, unanswered_count, total_count, passed,
    time_spent_seconds, submitted_at, auto_submitted
  ) values (
    v_attempt.organization_id, v_attempt.id, v_attempt.exam_id, v_attempt.student_id,
    v_score, v_max, v_percent,
    v_correct, v_answered - v_correct, v_total - v_answered, v_total,
    v_percent >= coalesce(v_pass, 0),
    greatest(0, floor(extract(epoch from (v_submitted - v_attempt.started_at)))::integer),
    v_submitted, v_attempt.auto_submitted
  )
  on conflict (attempt_id) do nothing;

  update public.exam_attempts
     set status = 'graded', score = v_score, max_score = v_max,
         submitted_at = v_submitted, updated_at = now()
   where id = p_attempt_id;

  select * into v_result from public.exam_results where attempt_id = p_attempt_id;
  return v_result;
end;
$$;

-- Yakunlash: qo'lda topshirish → 'submitted', vaqt tugashi → 'expired'; ikkalasi ham darhol baholanadi.
create or replace function private.finalize_attempt(p_attempt uuid, p_auto boolean)
returns void
language plpgsql
set search_path = ''
as $$
begin
  update public.exam_attempts
     set status = case when p_auto then 'expired'::public.attempt_status
                       else 'submitted'::public.attempt_status end,
         submitted_at = least(now(), deadline_at),
         auto_submitted = p_auto,
         updated_at = now()
   where id = p_attempt and status = 'in_progress';
  if found then
    insert into public.attempt_events (attempt_id, type)
    values (p_attempt, case when p_auto then 'auto_submit' else 'submit' end);
  end if;
  perform public.grade_attempt(p_attempt);
end;
$$;

-- Cron: muddati o'tgan ochiq urinishlar (o'quvchi brauzerni yopgan bo'lsa ham).
-- SKIP LOCKED — o'quvchi ayni paytda topshirayotgan urinish kutilmaydi (u o'zi baholanadi).
create or replace function public.expire_overdue_attempts(p_exam uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_n  integer := 0;
begin
  for v_id in
    select t.id from public.exam_attempts t
     where t.status = 'in_progress' and t.deadline_at <= now()
       and (p_exam is null or t.exam_id = p_exam)
     order by t.deadline_at
     for update skip locked
  loop
    perform private.finalize_attempt(v_id, true);
    v_n := v_n + 1;
  end loop;
  -- Oldingi versiyalardan qolgan baholanmagan yopiq urinishlar ham baholanadi.
  for v_id in
    select t.id from public.exam_attempts t
     where t.status in ('submitted', 'expired')
       and (p_exam is null or t.exam_id = p_exam)
     for update skip locked
  loop
    perform public.grade_attempt(v_id);
    v_n := v_n + 1;
  end loop;
  return v_n;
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
  perform public.expire_overdue_attempts(p_exam);
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Snapshot butunligi: ishlatilgan savol kaliti/variantlari o'zgarmaydi
-- ---------------------------------------------------------------------
-- pg_trigger_depth() = 1 — to'g'ridan-to'g'ri so'rov. Kaskad o'chirish (tashkilot/bank o'chirilishi)
-- ichki trigger orqali keladi va to'sqinlik qilinmaydi.
create function private.guard_used_question_key()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_changed boolean;
begin
  if tg_op = 'DELETE' then
    v_changed := true;
  elsif tg_table_name = 'question_answer_keys' then
    v_changed := new.correct_option_id is distinct from old.correct_option_id
                 or new.question_id is distinct from old.question_id;
  else
    v_changed := new.question_id is distinct from old.question_id;
  end if;
  if v_changed and pg_trigger_depth() = 1 and private.question_in_use(old.question_id) then
    raise exception 'Savol imtihonda ishlatilgan — kalit va variantlarni o''zgartirib bo''lmaydi'
      using errcode = 'P0001', hint = 'question_in_use';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger question_answer_keys_guard_used
  before update or delete on public.question_answer_keys
  for each row execute function private.guard_used_question_key();
create trigger question_options_guard_used
  before update or delete on public.question_options
  for each row execute function private.guard_used_question_key();

-- ---------------------------------------------------------------------
-- 4. O'quvchi: natijani ko'rib chiqish (sozlamalarga bo'ysunadi)
-- ---------------------------------------------------------------------
-- To'g'ri javoblar ko'rinadimi: topshirgach yoki imtihon tugagach.
create function private.can_see_answers(p_exam uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.exams e
    where e.id = p_exam
      and e.result_visibility <> 'none'
      and (e.answers_visibility = 'after_submit'
           or (e.answers_visibility = 'after_end'
               and private.exam_effective_status(e.status, e.start_at, e.end_at) in ('completed', 'archived')))
  )
$$;

create function public.get_attempt_review(p_attempt uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v         public.exam_attempts%rowtype;
  e         public.exams%rowtype;
  v_full    boolean;
  v_answers boolean;
begin
  v := private.lock_my_attempt(p_attempt);  -- egalik; muddat o'tgan bo'lsa avto-topshiradi
  select * into e from public.exams where id = v.exam_id;

  -- Ochiq urinishda hech narsa (savol ham, kalit ham) qaytmaydi.
  if v.status not in ('graded') then
    return jsonb_build_object('available', false, 'reason', 'not_finished',
                              'showAnswers', false, 'items', '[]'::jsonb);
  end if;

  v_full := e.result_visibility = 'full' and private.can_see_own_result(e.id);
  v_answers := private.can_see_answers(e.id);

  if not v_full and not v_answers then
    return jsonb_build_object('available', false,
      'reason', case when e.answers_visibility = 'after_end' and e.result_visibility <> 'none'
                     then 'after_end' else 'hidden' end,
      'showAnswers', false, 'items', '[]'::jsonb);
  end if;

  return jsonb_build_object(
    'available', true,
    'reason', null,
    'showAnswers', v_answers,
    'showSelection', v_full,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'position', aq.position,
               'text', aq.snapshot ->> 'text',
               'points', aq.points,
               'options', (select coalesce(jsonb_agg(jsonb_build_object(
                                     'id', o ->> 'id', 'label', o ->> 'label', 'text', o ->> 'text')
                                   order by (o ->> 'position')::integer), '[]'::jsonb)
                             from jsonb_array_elements(aq.snapshot -> 'options') o),
               'selectedOptionId', case when v_full then sa.selected_option_id end,
               'isCorrect', case when v_full then coalesce(sa.is_correct, false) end,
               'awardedPoints', case when v_full then coalesce(sa.awarded_points, 0) end,
               'correctOptionId', case when v_answers then k.correct_option_id end,
               'explanation', case when v_answers then k.explanation end)
             order by aq.position)
        from public.attempt_questions aq
        left join public.student_answers sa on sa.attempt_question_id = aq.id
        left join public.question_answer_keys k on k.question_id = aq.question_id
       where aq.attempt_id = v.id), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Imtihon oynasi holati: natijada yangi ko'rsatkichlar
-- ---------------------------------------------------------------------
create or replace function public.get_attempt_state(p_attempt uuid)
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
             'unanswered', case when e.result_visibility = 'full' then r.unanswered_count end,
             'totalCount', r.total_count,
             'timeSpentSeconds', r.time_spent_seconds)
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


-- ---------------------------------------------------------------------
-- 6. Huquqlar
-- ---------------------------------------------------------------------
revoke all on function public.grade_attempt(uuid) from public, anon, authenticated;
grant execute on function public.grade_attempt(uuid) to service_role;
revoke all on function private.finalize_attempt(uuid, boolean) from public, anon, authenticated;
revoke all on function public.expire_overdue_attempts(uuid) from public, anon, authenticated;
grant execute on function public.expire_overdue_attempts(uuid) to service_role;
revoke all on function private.guard_used_question_key() from public, anon, authenticated;
revoke all on function private.can_see_answers(uuid) from public, anon, authenticated;
revoke all on function public.get_attempt_review(uuid) from public, anon;
grant execute on function public.get_attempt_review(uuid) to authenticated, service_role;

-- Natija jadvaliga hech kim (o'quvchi ham, o'qituvchi ham) to'g'ridan-to'g'ri yoza olmaydi:
-- faqat grade_attempt (SECURITY DEFINER) yozadi.
revoke insert, update, delete, truncate on public.exam_results from anon, authenticated;
revoke update (is_correct, awarded_points) on public.student_answers from anon, authenticated;

notify pgrst, 'reload schema';
