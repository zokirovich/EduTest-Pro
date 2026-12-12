-- =====================================================================
-- EduTest Pro — avtomatik baholash testlari (8-bosqich)
--
-- Ishga tushirish:
--   * Supabase Dashboard → SQL Editor → shu faylni to'liq qo'yib → Run
--   * yoki: psql "$DATABASE_URL" -f supabase/tests/grading_test.sql
--
-- Senariylar: hammasi to'g'ri, hammasi xato, javobsiz, aralash, tozalangan javob, foiz yaxlitlash,
-- nolga bo'lish, snapshot (ball va variantlar), ishlatilgan kalitni o'zgartirish taqiqi,
-- vaqt tugashi (expired), cron, ikki marta topshirish, mijoz soxta ball yuborishi,
-- natija ko'rinishi (yo'q / foiz / to'liq; javoblar topshirgach / imtihon tugagach).
-- Har chaqiriq haqiqiy rol nomidan. Oxirida hammasi ROLLBACK.
-- =====================================================================

drop table if exists pg_temp.grade_results;
drop table if exists pg_temp.grade_results;
create temp table grade_results (n integer, test text, ok boolean, detail text);

create or replace function pg_temp.run_check(
  p_name text, p_role text, p_uid uuid, p_sql text, p_expect integer
) returns jsonb
language plpgsql
as $$
declare
  v_n   bigint;
  v_ok  boolean;
  v_msg text := '';
begin
  perform set_config('request.jwt.claims',
    case when p_uid is null then '' else json_build_object('sub', p_uid, 'role', p_role)::text end, true);
  if p_role is not null then
    perform set_config('role', p_role, true);
  end if;
  begin
    if p_expect = -1 then
      execute p_sql;
      v_ok := false;
      v_msg := 'taqiq kutilgan edi, lekin amal bajarildi';
    elsif p_expect = -2 then
      execute p_sql;
      v_ok := true;
      v_msg := 'bajarildi';
    else
      execute p_sql into v_n;
      v_ok := v_n = p_expect;
      v_msg := format('kutilgan %s, olindi %s', p_expect, v_n);
    end if;
  exception when others then
    v_ok := p_expect = -1;
    v_msg := format('%s: %s', sqlstate, sqlerrm);
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return jsonb_build_object('test', p_name, 'ok', v_ok, 'detail', v_msg);
end;
$$;

-- Xato kutiladi va uning hint'i aynan shu bo'lishi kerak (xabar natijada ko'rsatiladi).
create or replace function pg_temp.expect_error(
  p_name text, p_role text, p_uid uuid, p_sql text, p_hint text
) returns jsonb
language plpgsql
as $$
declare
  v_ok  boolean;
  v_msg text;
  v_hint text;
begin
  perform set_config('request.jwt.claims',
    case when p_uid is null then '' else json_build_object('sub', p_uid, 'role', p_role)::text end, true);
  if p_role is not null then
    perform set_config('role', p_role, true);
  end if;
  begin
    execute p_sql;
    v_ok := false;
    v_msg := 'xato kutilgan edi, lekin amal bajarildi';
  exception when others then
    get stacked diagnostics v_hint = pg_exception_hint;
    v_ok := coalesce(v_hint, '') = p_hint;
    v_msg := format('[%s] %s', coalesce(nullif(v_hint, ''), sqlstate), sqlerrm);
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return jsonb_build_object('test', p_name, 'ok', v_ok, 'detail', v_msg);
end;
$$;

-- jsonb natijani bir maydonini olish (rol nomidan)
create or replace function pg_temp.as_user(p_uid uuid, p_sql text) returns jsonb
language plpgsql as $$
declare v jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  execute p_sql into v;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return v;
exception when others then
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  raise;
end;
$$;

-- Urinish savollariga naqsh bo'yicha javob beradi (o'quvchi nomidan, save_answer orqali):
--   C — to'g'ri, W — xato, N — javobsiz, X — javob berib keyin tozalangan (null).
-- To'g'ri variant test egasi (postgres) tomonidan topiladi; o'quvchi faqat variant id yuboradi.
create or replace function pg_temp.answer(p_uid uuid, p_attempt uuid, p_pattern text) returns void
language plpgsql as $$
declare
  aq   record;
  ch   text;
  v_ok uuid;
  v_no uuid;
  seq  bigint := 1;
begin
  for aq in select a.id, a.question_id, a.position from public.attempt_questions a
             where a.attempt_id = p_attempt order by a.position loop
    ch := substr(p_pattern, aq.position, 1);
    select k.correct_option_id into v_ok from public.question_answer_keys k where k.question_id = aq.question_id;
    select o.id into v_no from public.question_options o
     where o.question_id = aq.question_id and o.id <> v_ok order by o.position limit 1;
    if ch in ('C', 'W', 'X') then
      perform pg_temp.as_user(p_uid, format('select public.save_answer(%L, %L, %s, %L)',
        aq.id, case when ch = 'W' then v_no else v_ok end, seq, gen_random_uuid()));
      seq := seq + 1;
    end if;
    if ch = 'X' then
      perform pg_temp.as_user(p_uid, format('select public.save_answer(%L, null, %s, %L)', aq.id, seq, gen_random_uuid()));
      seq := seq + 1;
    end if;
  end loop;
end;
$$;

do $test$
declare
  r      jsonb[] := '{}';
  x      jsonb;
  res    public.exam_results%rowtype;
  org    uuid := gen_random_uuid();
  tg     uuid := gen_random_uuid();
  t2     uuid := gen_random_uuid();
  s      uuid[] := array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(),
                         gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  cg     uuid := gen_random_uuid();
  bk     uuid := gen_random_uuid();
  e5     uuid := gen_random_uuid();  -- 5 savol x 2 ball, o'tish 60%, natija to'liq, javoblar topshirgach
  e3     uuid := gen_random_uuid();  -- 3 savol x 1 ball (foiz yaxlitlash)
  ez     uuid := gen_random_uuid();  -- 2 savol, ball 0 ga tushiriladi (nolga bo'lish)
  ep     uuid := gen_random_uuid();  -- natija: faqat foiz
  en     uuid := gen_random_uuid();  -- natija: ko'rsatilmaydi
  ef     uuid := gen_random_uuid();  -- natija to'liq, javoblar ko'rsatilmaydi
  eend   uuid := gen_random_uuid();  -- javoblar imtihon tugagach
  q      uuid;
  i      integer;
  a      uuid[] := '{}';
  aid    uuid;
  aq1    uuid;
  st     jsonb;
  v_cnt  integer;
  v_num  numeric;
  v_ts   timestamptz;
  v_txt  text;
begin
  begin
    ------------------------------------------------------------------
    -- FIXTURE'lar
    ------------------------------------------------------------------
    insert into public.organizations (id, name, slug) values (org, 'Grade test', 'grade-' || substr(org::text, 1, 8));
    insert into auth.users (id, aud, role, email, created_at, updated_at)
    select u, 'authenticated', 'authenticated', u::text || '@grade.test', now(), now()
      from unnest(array[tg, t2] || s) u;
    insert into public.profiles (id, organization_id, login, full_name)
    select u, org, 'grade.' || substr(u::text, 1, 8), 'O''quvchi ' || n from unnest(s) with ordinality t(u, n);
    insert into public.profiles (id, organization_id, login, full_name) values
      (tg, org, 'grade.teacher', 'Baho O''qituvchi'), (t2, org, 'grade.teacher2', 'Begona O''qituvchi');
    insert into public.organization_members (organization_id, user_id, role)
    select org, u, 'student' from unnest(s) u;
    insert into public.organization_members (organization_id, user_id, role) values (org, tg, 'teacher'), (org, t2, 'teacher');
    insert into public.classes (id, organization_id, name, academic_year, teacher_id) values (cg, org, '10-B', '2026-2027', tg);
    insert into public.class_students (class_id, student_id) select cg, u from unnest(s) u;
    insert into public.question_banks (id, organization_id, owner_id, title) values (bk, org, tg, 'Baholash banki');
    for i in 1..8 loop
      q := gen_random_uuid();
      insert into public.questions (id, bank_id, text, points) values (q, bk, 'Baholash savoli ' || i, 1);
      insert into public.question_options (question_id, position, text)
      select q, p, chr(64 + p) || '-variant ' || i from generate_series(1, 4) p;
      insert into public.question_answer_keys (question_id, correct_option_id, explanation)
      select q, o.id, 'TUSHUNTIRISH ' || i from public.question_options o where o.question_id = q and o.position = 2;
    end loop;
    insert into public.exams (id, organization_id, bank_id, created_by, title, status, duration_minutes,
                              start_at, end_at, question_count, question_points, max_attempts, pass_percent,
                              result_visibility, answers_visibility) values
      (e5,   org, bk, tg, 'Asosiy',        'active', 30, now() - interval '2 hours', now() + interval '1 day', 5, 2, 8, 60, 'full', 'after_submit'),
      (e3,   org, bk, tg, 'Uch savol',     'active', 30, now() - interval '2 hours', now() + interval '1 day', 3, 1, 1, 0, 'full', 'never'),
      (ez,   org, bk, tg, 'Nol ball',      'active', 30, now() - interval '2 hours', now() + interval '1 day', 2, 1, 1, 0, 'full', 'never'),
      (ep,   org, bk, tg, 'Faqat foiz',    'active', 30, now() - interval '2 hours', now() + interval '1 day', 3, 1, 1, 0, 'percent', 'never'),
      (en,   org, bk, tg, 'Yashirin',      'active', 30, now() - interval '2 hours', now() + interval '1 day', 3, 1, 1, 0, 'none', 'never'),
      (ef,   org, bk, tg, 'Javobsiz ko''rinish', 'active', 30, now() - interval '2 hours', now() + interval '1 day', 3, 1, 1, 0, 'full', 'never'),
      (eend, org, bk, tg, 'Tugagach',      'active', 30, now() - interval '2 hours', now() + interval '1 day', 3, 1, 1, 0, 'full', 'after_end');
    insert into public.exam_assignments (exam_id, class_id)
    select x2, cg from unnest(array[e5, e3, ez, ep, en, ef, eend]) x2;

    ------------------------------------------------------------------
    -- 1. Hammasi to'g'ri
    ------------------------------------------------------------------
    aid := (pg_temp.as_user(s[1], format('select public.start_exam_attempt(%L)', e5)) ->> 'attemptId')::uuid;
    update public.exam_attempts set started_at = now() - interval '10 minutes' where id = aid;
    perform pg_temp.answer(s[1], aid, 'CCCCC');
    x := pg_temp.as_user(s[1], format('select public.submit_attempt(%L)', aid));
    select * into res from public.exam_results where attempt_id = aid;
    r := r || jsonb_build_object('test', 'hammasi to''g''ri: 10/10, 100%, 5 to''g''ri, o''tdi',
      'ok', res.score = 10 and res.max_score = 10 and res.percent = 100 and res.correct_count = 5
            and res.wrong_count = 0 and res.unanswered_count = 0 and res.total_count = 5 and res.passed,
      'detail', format('%s/%s, %s%%, %s/%s/%s jami %s', res.score, res.max_score, res.percent,
                       res.correct_count, res.wrong_count, res.unanswered_count, res.total_count));
    r := r || jsonb_build_object('test', 'vaqt: sarflangan vaqt boshlanish→topshirish (~600 s), submitted_at yozilgan',
      'ok', res.time_spent_seconds between 595 and 660 and res.submitted_at is not null
            and res.submitted_at = (select t.submitted_at from public.exam_attempts t where t.id = aid)
            and not res.auto_submitted,
      'detail', format('%s s, %s', res.time_spent_seconds, res.submitted_at));
    select count(*) into v_cnt from public.student_answers where attempt_id = aid and is_correct and awarded_points = 2;
    r := r || jsonb_build_object('test', 'javoblar: har biri is_correct va ball snapshot''dan (2) bilan belgilandi',
      'ok', v_cnt = 5, 'detail', format('%s ta', v_cnt));

    ------------------------------------------------------------------
    -- 2. Ikki marta topshirish (idempotent)
    ------------------------------------------------------------------
    v_ts := res.graded_at;
    x := pg_temp.as_user(s[1], format('select public.submit_attempt(%L)', aid));
    select count(*) into v_cnt from public.exam_results where attempt_id = aid;
    select * into res from public.exam_results where attempt_id = aid;
    r := r || jsonb_build_object('test', 'ikki marta submit: alreadySubmitted, natija bitta, qayta hisoblanmadi',
      'ok', (x ->> 'alreadySubmitted')::boolean and v_cnt = 1 and res.graded_at = v_ts and res.score = 10,
      'detail', x::text);
    perform public.grade_attempt(aid);
    perform public.grade_attempt(aid);
    select count(*) into v_cnt from public.exam_results where attempt_id = aid;
    select count(*) filter (where type = 'submit') into i from public.attempt_events where attempt_id = aid;
    r := r || jsonb_build_object('test', 'ikki marta grade_attempt (server): bitta natija, bitta submit hodisasi',
      'ok', v_cnt = 1 and i = 1, 'detail', format('natija %s, hodisa %s', v_cnt, i));
    x := pg_temp.as_user(s[1], format('select public.save_answer(%L, null, 999, %L)',
      (select a2.id from public.attempt_questions a2 where a2.attempt_id = aid and a2.position = 1), gen_random_uuid()));
    r := r || jsonb_build_object('test', 'topshirilgandan keyin javob o''zgarmaydi (closed), ball o''sha',
      'ok', x ->> 'status' = 'closed' and (select r2.score from public.exam_results r2 where r2.attempt_id = aid) = 10
            and (select count(*) from public.student_answers sa where sa.attempt_id = aid and sa.selected_option_id is null) = 0,
      'detail', x::text);

    ------------------------------------------------------------------
    -- 3. Hammasi xato / javobsiz / aralash
    ------------------------------------------------------------------
    aid := (pg_temp.as_user(s[2], format('select public.start_exam_attempt(%L)', e5)) ->> 'attemptId')::uuid;
    perform pg_temp.answer(s[2], aid, 'WWWWW');
    perform pg_temp.as_user(s[2], format('select public.submit_attempt(%L)', aid));
    select * into res from public.exam_results where attempt_id = aid;
    r := r || jsonb_build_object('test', 'hammasi xato: 0 ball, 0%, 5 xato, o''tmadi',
      'ok', res.score = 0 and res.percent = 0 and res.wrong_count = 5 and res.correct_count = 0
            and res.unanswered_count = 0 and not res.passed,
      'detail', format('%s/%s, %s%%, xato %s', res.score, res.max_score, res.percent, res.wrong_count));

    aid := (pg_temp.as_user(s[3], format('select public.start_exam_attempt(%L)', e5)) ->> 'attemptId')::uuid;
    perform pg_temp.as_user(s[3], format('select public.submit_attempt(%L)', aid));
    select * into res from public.exam_results where attempt_id = aid;
    r := r || jsonb_build_object('test', 'hammasi javobsiz: 5 javobsiz, 0 xato, 0 ball',
      'ok', res.unanswered_count = 5 and res.wrong_count = 0 and res.correct_count = 0 and res.score = 0
            and res.max_score = 10 and not res.passed,
      'detail', format('javobsiz %s, maks %s', res.unanswered_count, res.max_score));

    aid := (pg_temp.as_user(s[4], format('select public.start_exam_attempt(%L)', e5)) ->> 'attemptId')::uuid;
    perform pg_temp.answer(s[4], aid, 'CCCWN');
    perform pg_temp.as_user(s[4], format('select public.submit_attempt(%L)', aid));
    select * into res from public.exam_results where attempt_id = aid;
    r := r || jsonb_build_object('test', 'aralash 3/1/1: 6/10 = 60.00%, chegarada o''tdi (60 >= 60)',
      'ok', res.score = 6 and res.percent = 60 and res.correct_count = 3 and res.wrong_count = 1
            and res.unanswered_count = 1 and res.passed,
      'detail', format('%s/%s, %s%%, o''tdi=%s', res.score, res.max_score, res.percent, res.passed));

    aid := (pg_temp.as_user(s[5], format('select public.start_exam_attempt(%L)', e5)) ->> 'attemptId')::uuid;
    perform pg_temp.answer(s[5], aid, 'CXXCW');
    perform pg_temp.as_user(s[5], format('select public.submit_attempt(%L)', aid));
    select * into res from public.exam_results where attempt_id = aid;
    r := r || jsonb_build_object('test', 'tozalangan javob (null) javobsiz hisoblanadi, 4/10 = 40% o''tmadi',
      'ok', res.unanswered_count = 2 and res.correct_count = 2 and res.wrong_count = 1 and res.percent = 40 and not res.passed,
      'detail', format('%s/%s/%s, %s%%', res.correct_count, res.wrong_count, res.unanswered_count, res.percent));

    ------------------------------------------------------------------
    -- 4. Foiz: yaxlitlash va nolga bo'lish
    ------------------------------------------------------------------
    aid := (pg_temp.as_user(s[1], format('select public.start_exam_attempt(%L)', e3)) ->> 'attemptId')::uuid;
    perform pg_temp.answer(s[1], aid, 'CWN');
    perform pg_temp.as_user(s[1], format('select public.submit_attempt(%L)', aid));
    select * into res from public.exam_results where attempt_id = aid;
    r := r || jsonb_build_object('test', 'foiz: 1/3 = 33.33 (ikki xona aniqlik)',
      'ok', res.percent = 33.33 and res.score = 1 and res.max_score = 3, 'detail', format('%s%%', res.percent));

    -- Imtihon formasi 0 ballni qabul qilmaydi, snapshot esa yaratilgach o'zgarmaydi (trigger).
    -- Shuning uchun 0 balli urinish snapshot'i test egasi tomonidan to'g'ridan-to'g'ri yaratiladi.
    aid := gen_random_uuid();
    insert into public.exam_attempts (id, organization_id, exam_id, student_id, attempt_no, deadline_at)
    values (aid, org, ez, s[1], 1, now() + interval '30 minutes');
    insert into public.attempt_questions (attempt_id, question_id, position, points, snapshot)
    select aid, q2.id, row_number() over (order by q2.text), 0,
           jsonb_build_object('text', q2.text, 'type', 'mcq', 'points', 0, 'options',
             (select jsonb_agg(jsonb_build_object('id', o.id, 'position', o.position,
                                                  'label', chr(64 + o.position), 'text', o.text) order by o.position)
                from public.question_options o where o.question_id = q2.id))
      from (select * from public.questions where bank_id = bk order by text limit 2) q2;
    perform pg_temp.answer(s[1], aid, 'CC');
    x := pg_temp.as_user(s[1], format('select public.submit_attempt(%L)', aid));
    select * into res from public.exam_results where attempt_id = aid;
    r := r || jsonb_build_object('test', 'nolga bo''lish: maks. ball 0 — xato yo''q, foiz 0',
      'ok', res.max_score = 0 and res.percent = 0 and res.correct_count = 2 and res.score = 0,
      'detail', format('maks %s, %s%%', res.max_score, res.percent));

    ------------------------------------------------------------------
    -- 5. Faqat snapshot + kalit
    ------------------------------------------------------------------
    aid := (pg_temp.as_user(s[6], format('select public.start_exam_attempt(%L)', e5)) ->> 'attemptId')::uuid;
    perform pg_temp.answer(s[6], aid, 'CCCCC');
    -- Savol bali bankda o'zgardi — baholash snapshot'dagi balni oladi.
    update public.questions q2 set points = 50 from public.attempt_questions a2
     where a2.attempt_id = aid and a2.question_id = q2.id;
    select a2.id into aq1 from public.attempt_questions a2 where a2.attempt_id = aid and a2.position = 1;
    r := r || pg_temp.run_check('snapshot: o''zgarmas (trigger), hatto ichki rol ham yangilay olmaydi', null, null,
      format('update public.attempt_questions set points = 100 where id = %L', aq1), -1);
    -- Snapshot'da yo'q variantni javob sifatida yozib bo'lmaydi (trigger) — hatto ichki rol ham.
    r := r || pg_temp.run_check('snapshot: boshqa savolning varianti javob sifatida yozilmaydi (hatto ichki rol)', null, null,
      format($q$update public.student_answers set selected_option_id =
                 (select o.id from public.question_options o
                   where o.question_id <> (select question_id from public.attempt_questions where id = %L) limit 1)
               where attempt_question_id = %L$q$, aq1, aq1), -1);
    perform pg_temp.as_user(s[6], format('select public.submit_attempt(%L)', aid));
    select * into res from public.exam_results where attempt_id = aid;
    r := r || jsonb_build_object('test', 'snapshot: bankdagi ball o''zgarishi ta''sir qilmaydi (maks 10)',
      'ok', res.max_score = 10, 'detail', format('maks %s', res.max_score));
    r := r || jsonb_build_object('test', 'snapshot: ball snapshot''dagi qiymatdan (5 x 2 = 10, bankdagi 50 emas)',
      'ok', res.correct_count = 5 and res.wrong_count = 0 and res.score = 10,
      'detail', format('to''g''ri %s, xato %s, ball %s', res.correct_count, res.wrong_count, res.score));

    r := r || pg_temp.expect_error('kalit: ishlatilgan savolning to''g''ri javobini o''qituvchi o''zgartira olmaydi',
      'authenticated', tg,
      format($q$update public.question_answer_keys k set correct_option_id =
                 (select o.id from public.question_options o where o.question_id = k.question_id and o.position = 1)
               where k.question_id = (select question_id from public.attempt_questions where id = %L)$q$, aq1),
      'question_in_use');
    r := r || pg_temp.expect_error('kalit: ishlatilgan savolning variantini o''chirib bo''lmaydi',
      'authenticated', tg,
      format($q$delete from public.question_options o
               where o.question_id = (select question_id from public.attempt_questions where id = %L) and o.position = 4$q$, aq1),
      'question_in_use');

    ------------------------------------------------------------------
    -- 6. Vaqt tugashi (expired) va cron
    ------------------------------------------------------------------
    aid := (pg_temp.as_user(s[7], format('select public.start_exam_attempt(%L)', e5)) ->> 'attemptId')::uuid;
    perform pg_temp.answer(s[7], aid, 'CCNNN');
    update public.exam_attempts set started_at = now() - interval '40 minutes',
                                    deadline_at = now() - interval '10 minutes' where id = aid;
    x := pg_temp.as_user(s[7], format('select public.save_answer(%L, %L, 99, %L)',
      (select a2.id from public.attempt_questions a2 where a2.attempt_id = aid and a2.position = 3),
      (select k.correct_option_id from public.attempt_questions a2 join public.question_answer_keys k on k.question_id = a2.question_id
        where a2.attempt_id = aid and a2.position = 3), gen_random_uuid()));
    select * into res from public.exam_results where attempt_id = aid;
    r := r || jsonb_build_object('test', 'vaqt tugagan: kech javob rad (time_up), urinish expired→baholandi',
      'ok', x ->> 'status' = 'time_up' and res.correct_count = 2 and res.unanswered_count = 3 and res.auto_submitted
            and (select t.status from public.exam_attempts t where t.id = aid) = 'graded',
      'detail', format('%s; to''g''ri %s, javobsiz %s', x ->> 'status', res.correct_count, res.unanswered_count));
    r := r || jsonb_build_object('test', 'vaqt tugagan: submitted_at = deadline, sarflangan vaqt = 30 daqiqa (1800 s)',
      'ok', res.submitted_at = (select t.deadline_at from public.exam_attempts t where t.id = aid)
            and res.time_spent_seconds = 1800,
      'detail', format('%s s', res.time_spent_seconds));

    aid := (pg_temp.as_user(s[8], format('select public.start_exam_attempt(%L)', e5)) ->> 'attemptId')::uuid;
    perform pg_temp.answer(s[8], aid, 'CWCNN');
    update public.exam_attempts set started_at = now() - interval '31 minutes',
                                    deadline_at = now() - interval '1 minute' where id = aid;
    v_cnt := public.expire_overdue_attempts();
    select * into res from public.exam_results where attempt_id = aid;
    select count(*) into i from public.attempt_events where attempt_id = aid and type = 'auto_submit';
    r := r || jsonb_build_object('test', 'cron: o''quvchi qaytmasa ham muddati o''tgan urinish expired→baholandi',
      'ok', v_cnt >= 1 and res.id is not null and res.auto_submitted and res.score = 4 and res.percent = 40 and i = 1
            and (select t.status from public.exam_attempts t where t.id = aid) = 'graded',
      'detail', format('cron %s ta, ball %s, hodisa %s', v_cnt, res.score, i));
    v_cnt := public.expire_overdue_attempts();
    r := r || jsonb_build_object('test', 'cron: qayta ishga tushirish hech narsa o''zgartirmaydi (idempotent)',
      'ok', v_cnt = 0 and (select count(*) from public.exam_results where attempt_id = aid) = 1,
      'detail', format('%s ta', v_cnt));
    -- Server (service_role) muddati o'tgan ochiq urinishni to'g'ridan-to'g'ri baholasa ham expired belgilanadi.
    aid := (pg_temp.as_user(s[3], format('select public.start_exam_attempt(%L)', e3)) ->> 'attemptId')::uuid;
    perform pg_temp.answer(s[3], aid, 'CNN');
    update public.exam_attempts set started_at = now() - interval '35 minutes',
                                    deadline_at = now() - interval '5 minutes' where id = aid;
    res := public.grade_attempt(aid);
    r := r || jsonb_build_object('test', 'grade_attempt (server): muddati o''tgan ochiq urinish expired deb baholanadi',
      'ok', res.auto_submitted and res.correct_count = 1 and res.time_spent_seconds = 1800
            and (select count(*) from public.attempt_events ev where ev.attempt_id = aid and ev.type = 'auto_submit') = 1
            and (select t.auto_submitted from public.exam_attempts t where t.id = aid),
      'detail', format('auto=%s, %s s', res.auto_submitted, res.time_spent_seconds));
    r := r || pg_temp.expect_error('grade_attempt: ochiq (muddati o''tmagan) urinishni baholab bo''lmaydi', null, null,
      format('select public.grade_attempt(%L)',
        (pg_temp.as_user(s[2], format('select public.start_exam_attempt(%L)', e3)) ->> 'attemptId')), 'attempt_open');

    ------------------------------------------------------------------
    -- 7. Mijoz soxta ball yuborishi
    ------------------------------------------------------------------
    aid := (select t.id from public.exam_attempts t where t.student_id = s[2] and t.exam_id = e5);
    r := r || pg_temp.run_check('soxta ball: o''quvchi exam_results ballini yangilay olmaydi', 'authenticated', s[2],
      format('update public.exam_results set score = max_score, percent = 100, passed = true where attempt_id = %L', aid), -1);
    r := r || pg_temp.run_check('soxta ball: o''quvchi exam_results ga natija qo''sha olmaydi', 'authenticated', s[2],
      format($q$insert into public.exam_results (organization_id, attempt_id, exam_id, student_id, score, max_score,
               percent, correct_count, wrong_count, unanswered_count, total_count, passed, time_spent_seconds, submitted_at)
               values (%L, %L, %L, %L, 10, 10, 100, 5, 0, 0, 5, true, 1, now())$q$, org, aid, e5, s[2]), -1);
    r := r || pg_temp.run_check('soxta ball: o''quvchi javobini "to''g''ri" deb belgilay olmaydi', 'authenticated', s[2],
      format('update public.student_answers set is_correct = true, awarded_points = 2 where attempt_id = %L', aid), -1);
    r := r || pg_temp.run_check('soxta ball: o''quvchi grade_attempt ni chaqira olmaydi', 'authenticated', s[2],
      format('select public.grade_attempt(%L)', aid), -1);
    r := r || pg_temp.run_check('soxta ball: save_answer ball/to''g''ri parametrini qabul qilmaydi', 'authenticated', s[2],
      format('select public.save_answer(%L, null, 5, gen_random_uuid(), 10)',
        (select a2.id from public.attempt_questions a2 where a2.attempt_id = aid limit 1)), -1);
    r := r || pg_temp.run_check('soxta ball: o''qituvchi ham natijani qo''lda o''zgartira olmaydi', 'authenticated', tg,
      format('update public.exam_results set score = max_score where attempt_id = %L', aid), -1);
    select * into res from public.exam_results where attempt_id = aid;
    r := r || jsonb_build_object('test', 'soxta ball: urinishlardan keyin ham natija 0/10 (o''zgarmadi)',
      'ok', res.score = 0 and res.percent = 0 and not res.passed, 'detail', format('%s/%s', res.score, res.max_score));

    ------------------------------------------------------------------
    -- 8. Natijani ko'rsatish sozlamalari
    ------------------------------------------------------------------
    aid := (select t.id from public.exam_attempts t where t.student_id = s[4] and t.exam_id = e5);
    st := pg_temp.as_user(s[4], format('select public.get_attempt_state(%L)', aid));
    x := pg_temp.as_user(s[4], format('select public.get_attempt_review(%L)', aid));
    r := r || jsonb_build_object('test', 'to''liq + javoblar topshirgach: ball, sanoqlar, vaqt va har savolda kalit/izoh',
      'ok', (st -> 'result' ->> 'percent')::numeric = 60 and (st -> 'result' ->> 'correct')::integer = 3
            and (st -> 'result' ->> 'totalCount')::integer = 5 and (st -> 'result' ->> 'timeSpentSeconds') is not null
            and (x ->> 'available')::boolean and (x ->> 'showAnswers')::boolean
            and jsonb_array_length(x -> 'items') = 5
            and (select bool_and(it ->> 'correctOptionId' is not null and it ->> 'explanation' like 'TUSHUNTIRISH%'
                                 and it ? 'isCorrect') from jsonb_array_elements(x -> 'items') it)
            and (select count(*) from jsonb_array_elements(x -> 'items') it where (it ->> 'isCorrect')::boolean) = 3,
      'detail', format('foiz %s, items %s', st -> 'result' ->> 'percent', jsonb_array_length(x -> 'items')));

    aid := (pg_temp.as_user(s[3], format('select public.start_exam_attempt(%L)', ef)) ->> 'attemptId')::uuid;
    perform pg_temp.answer(s[3], aid, 'CWN');
    perform pg_temp.as_user(s[3], format('select public.submit_attempt(%L)', aid));
    x := pg_temp.as_user(s[3], format('select public.get_attempt_review(%L)', aid));
    r := r || jsonb_build_object('test', 'to''liq + javoblar yo''q: o''z tanlovi va to''g''ri/xato bor, kalit va izoh YO''Q',
      'ok', (x ->> 'available')::boolean and not (x ->> 'showAnswers')::boolean
            and not jsonb_path_exists(x, 'strict $.items[*].correctOptionId ? (@ != null)')
            and not jsonb_path_exists(x, 'strict $.items[*].explanation ? (@ != null)')
            and position('TUSHUNTIRISH' in x::text) = 0
            and (x -> 'items' -> 0 ->> 'selectedOptionId') is not null,
      'detail', left(x::text, 160));

    aid := (pg_temp.as_user(s[3], format('select public.start_exam_attempt(%L)', ep)) ->> 'attemptId')::uuid;
    perform pg_temp.answer(s[3], aid, 'CCW');
    perform pg_temp.as_user(s[3], format('select public.submit_attempt(%L)', aid));
    st := pg_temp.as_user(s[3], format('select public.get_attempt_state(%L)', aid));
    x := pg_temp.as_user(s[3], format('select public.get_attempt_review(%L)', aid));
    r := r || jsonb_build_object('test', 'faqat foiz: ball/foiz bor, to''g''ri/xato soni va savollar ro''yxati yo''q',
      'ok', (st -> 'result' ->> 'percent')::numeric = 66.67 and st -> 'result' -> 'correct' = 'null'::jsonb
            and not (x ->> 'available')::boolean and jsonb_array_length(x -> 'items') = 0,
      'detail', format('%s; review %s', st -> 'result', x ->> 'reason'));

    aid := (pg_temp.as_user(s[3], format('select public.start_exam_attempt(%L)', en)) ->> 'attemptId')::uuid;
    perform pg_temp.answer(s[3], aid, 'CCC');
    perform pg_temp.as_user(s[3], format('select public.submit_attempt(%L)', aid));
    st := pg_temp.as_user(s[3], format('select public.get_attempt_state(%L)', aid));
    x := pg_temp.as_user(s[3], format('select public.get_attempt_review(%L)', aid));
    r := r || pg_temp.run_check('ko''rsatilmaydi: o''quvchi exam_results dan ham o''z natijasini o''qiy olmaydi', 'authenticated', s[3],
      format('select count(*) from public.exam_results where attempt_id = %L', aid), 0);
    r := r || jsonb_build_object('test', 'ko''rsatilmaydi: holatda natija null, ko''rib chiqish yopiq (lekin serverda baholangan)',
      'ok', st -> 'result' = 'null'::jsonb and not (x ->> 'available')::boolean
            and (select r2.score from public.exam_results r2 where r2.attempt_id = aid) = 3,
      'detail', format('result %s, review %s', st -> 'result', x ->> 'reason'));

    aid := (pg_temp.as_user(s[4], format('select public.start_exam_attempt(%L)', eend)) ->> 'attemptId')::uuid;
    x := pg_temp.as_user(s[4], format('select public.get_attempt_review(%L)', aid));
    r := r || jsonb_build_object('test', 'ochiq urinish: ko''rib chiqishda savol ham, kalit ham yo''q',
      'ok', not (x ->> 'available')::boolean and x ->> 'reason' = 'not_finished' and jsonb_array_length(x -> 'items') = 0,
      'detail', x::text);
    perform pg_temp.answer(s[4], aid, 'CWC');
    perform pg_temp.as_user(s[4], format('select public.submit_attempt(%L)', aid));
    x := pg_temp.as_user(s[4], format('select public.get_attempt_review(%L)', aid));
    r := r || jsonb_build_object('test', 'imtihon tugagach: hali tugamagan — kalit ko''rinmaydi',
      'ok', (x ->> 'available')::boolean and not (x ->> 'showAnswers')::boolean
            and position('TUSHUNTIRISH' in x::text) = 0,
      'detail', format('showAnswers %s', x ->> 'showAnswers'));
    update public.exams set start_at = now() - interval '3 hours', end_at = now() - interval '1 minute' where id = eend;
    x := pg_temp.as_user(s[4], format('select public.get_attempt_review(%L)', aid));
    r := r || jsonb_build_object('test', 'imtihon tugagach: tugadi — kalit va izoh ko''rinadi',
      'ok', (x ->> 'showAnswers')::boolean
            and (select bool_and(it ->> 'correctOptionId' is not null) from jsonb_array_elements(x -> 'items') it),
      'detail', format('showAnswers %s', x ->> 'showAnswers'));

    r := r || pg_temp.expect_error('ko''rib chiqish: begona o''quvchi boshqaning natijasini ko''rmaydi', 'authenticated', s[5],
      format('select public.get_attempt_review(%L)', aid), 'attempt_not_found');
    r := r || pg_temp.run_check('o''qituvchi: o''z imtihoni natijalarini ko''radi (5 savollik imtihon — 8 natija)', 'authenticated', tg,
      format('select count(*) from public.exam_results where exam_id = %L', e5), 8);
    r := r || pg_temp.run_check('begona o''qituvchi: boshqa imtihon natijalarini ko''rmaydi', 'authenticated', t2,
      format('select count(*) from public.exam_results where exam_id = %L', e5), 0);
    select count(*) into v_cnt from public.exam_results r2 where r2.exam_id = any (array[e5, e3, ez, ep, en, ef, eend])
       and r2.correct_count + r2.wrong_count + r2.unanswered_count <> r2.total_count;
    r := r || jsonb_build_object('test', 'butunlik: barcha natijalarda to''g''ri + xato + javobsiz = jami', 'ok', v_cnt = 0,
      'detail', format('mos kelmagan: %s', v_cnt));

    raise exception using errcode = 'P0001', message = 'ROLLBACK_FIXTURES';
  exception
    when raise_exception then
      if sqlerrm <> 'ROLLBACK_FIXTURES' then raise; end if;
  end;

  insert into grade_results (n, test, ok, detail)
  select ord, x2 ->> 'test', (x2 ->> 'ok')::boolean, x2 ->> 'detail'
  from unnest(r) with ordinality as t(x2, ord);
end
$test$;

select '== JAMI ==' as test,
       format('%s / %s o''tdi', count(*) filter (where ok), count(*)) as natija,
       case when bool_and(ok) then '✅ HAMMASI YASHIL' else '❌ XATO BOR' end as izoh,
       0 as tartib, 0 as n
from grade_results
union all
select format('%s. %s', n, test),
       case when ok then '✅ PASS' else '❌ FAIL' end,
       detail,
       case when ok then 2 else 1 end,
       n
from grade_results
order by tartib, n;
