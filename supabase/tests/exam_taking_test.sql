-- =====================================================================
-- EduTest Pro — o'quvchi imtihon oynasi server qoidalari testlari (7-bosqich)
--
-- Ishga tushirish:
--   * Supabase Dashboard → SQL Editor → shu faylni to'liq qo'yib → Run
--   * yoki: psql "$DATABASE_URL" -f supabase/tests/exam_taking_test.sql
--
-- Tekshiriladi: holatda to'g'ri javob yo'qligi, javob saqlash (idempotent, eskirgan client_seq),
-- vaqt tugaganda rad etish + avto-topshirish, topshirgandan keyin tahrir yo'qligi, heartbeat
-- (ikki qurilma), anti-cheat jurnali, cron avto-topshirishi. Har chaqiriq haqiqiy rol nomidan.
-- Oxirida hammasi ROLLBACK.
-- =====================================================================

drop table if exists pg_temp.take_results;
create temp table take_results (n integer, test text, ok boolean, detail text);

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

do $test$
declare
  r      jsonb[] := '{}';
  x      jsonb;
  org    uuid := gen_random_uuid();
  tg     uuid := gen_random_uuid();
  s1     uuid := gen_random_uuid();
  s2     uuid := gen_random_uuid();
  cg     uuid := gen_random_uuid();
  bk     uuid := gen_random_uuid();
  ea     uuid := gen_random_uuid();  -- anti-cheat yoqilgan, 10 savol
  eb     uuid := gen_random_uuid();  -- anti-cheat o'chiq, 3 savol
  ee     uuid := gen_random_uuid();  -- 10 daqiqadan keyin tugaydi, davomiylik 30
  q      uuid;
  i      integer;
  a1     uuid;
  a2     uuid;
  a3     uuid;
  a4     uuid;
  st     jsonb;
  aq1    uuid;
  aq2    uuid;
  o1     uuid;
  o2     uuid;
  ox     uuid;
  k1     uuid := gen_random_uuid();
  v_cnt  integer;
  v_txt  text;
begin
  begin
    ------------------------------------------------------------------
    -- FIXTURE'lar
    ------------------------------------------------------------------
    insert into public.organizations (id, name, slug) values (org, 'Take test', 'take-' || substr(org::text, 1, 8));
    insert into auth.users (id, aud, role, email, created_at, updated_at)
    select u, 'authenticated', 'authenticated', u::text || '@take.test', now(), now() from unnest(array[tg, s1, s2]) u;
    insert into public.profiles (id, organization_id, login, full_name) values
      (tg, org, 'take.teacher', 'Take Teacher'), (s1, org, 'take.s1', 'Ali Valiyev'), (s2, org, 'take.s2', 'Gani Karimov');
    insert into public.organization_members (organization_id, user_id, role) values
      (org, tg, 'teacher'), (org, s1, 'student'), (org, s2, 'student');
    insert into public.classes (id, organization_id, name, academic_year, teacher_id) values (cg, org, '9-A', '2026-2027', tg);
    insert into public.class_students (class_id, student_id) values (cg, s1), (cg, s2);
    insert into public.question_banks (id, organization_id, owner_id, title) values (bk, org, tg, 'Take bank');
    for i in 1..12 loop
      q := gen_random_uuid();
      insert into public.questions (id, bank_id, text, points) values (q, bk, 'Savol ' || i, 1);
      insert into public.question_options (question_id, position, text)
      select q, p, chr(64 + p) || '-javob ' || i from generate_series(1, 4) p;
      insert into public.question_answer_keys (question_id, correct_option_id, explanation)
      select q, o.id, 'Izoh ' || i from public.question_options o where o.question_id = q and o.position = 3;
    end loop;
    insert into public.exams (id, organization_id, bank_id, created_by, title, status, duration_minutes,
                              start_at, end_at, question_count, question_points, max_attempts, anti_cheat) values
      (ea, org, bk, tg, 'Anti-cheat imtihon', 'active', 30, now() - interval '1 hour', now() + interval '1 day', 10, 2, 1, true),
      (eb, org, bk, tg, 'Oddiy imtihon', 'active', 30, now() - interval '1 hour', now() + interval '1 day', 3, 1, 1, false),
      (ee, org, bk, tg, 'Tez tugaydi', 'active', 30, now() - interval '1 hour', now() + interval '10 minutes', 3, 1, 1, false);
    insert into public.exam_assignments (exam_id, class_id) select e2, cg from unnest(array[ea, eb, ee]) e2;

    a1 := (pg_temp.as_user(s1, format('select public.start_exam_attempt(%L)', ea)) ->> 'attemptId')::uuid;
    a2 := (pg_temp.as_user(s2, format('select public.start_exam_attempt(%L)', eb)) ->> 'attemptId')::uuid;

    ------------------------------------------------------------------
    -- 1. Holat: to'g'ri javob yo'q, maydonlar oq ro'yxatda
    ------------------------------------------------------------------
    st := pg_temp.as_user(s1, format('select public.get_attempt_state(%L)', a1));
    r := r || jsonb_build_object('test', 'holat: ochiq urinishda 10 savol, o''quvchi ismi va deadline bor',
      'ok', jsonb_array_length(st -> 'questions') = 10 and st ->> 'studentName' = 'Ali Valiyev'
            and st ->> 'status' = 'in_progress' and (st ->> 'deadlineAt') is not null and (st -> 'antiCheat')::boolean,
      'detail', format('%s savol, %s', jsonb_array_length(st -> 'questions'), st ->> 'studentName'));
    r := r || jsonb_build_object('test', 'holat: javobda kalit/to''g''ri/izoh maydoni YO''Q',
      'ok', not jsonb_path_exists(st, 'strict $.**.correct_option_id') and not jsonb_path_exists(st, 'strict $.**.is_correct')
            and not jsonb_path_exists(st, 'strict $.**.isCorrect') and not jsonb_path_exists(st, 'strict $.**.explanation')
            and not jsonb_path_exists(st, 'strict $.**.correct') and position('Izoh ' in st::text) = 0,
      'detail', 'jsonb_path tekshiruvi');
    select count(*) into v_cnt from jsonb_array_elements(st -> 'questions') qq
     where (select array_agg(k order by k) from jsonb_object_keys(qq) k) <> array['id', 'options', 'points', 'position', 'text', 'type']
        or exists (select 1 from jsonb_array_elements(qq -> 'options') oo
                    where (select array_agg(k order by k) from jsonb_object_keys(oo) k) <> array['id', 'label', 'text']);
    r := r || jsonb_build_object('test', 'holat: savol va variant maydonlari aynan oq ro''yxat', 'ok', v_cnt = 0,
      'detail', format('ortiqcha maydonli savol: %s', v_cnt));
    select count(*) into v_cnt from jsonb_array_elements(st -> 'questions') qq, jsonb_array_elements(qq -> 'options') oo
      join public.question_answer_keys k on k.correct_option_id = (oo ->> 'id')::uuid;
    r := r || jsonb_build_object('test', 'holat: to''g''ri variant ham boshqalardan farqlanmaydi (har savolda 4 ta, 1 tasi kalit)',
      'ok', v_cnt = 10, 'detail', format('kalitga mos variant: %s (10 kutiladi — belgisiz)', v_cnt));
    r := r || pg_temp.expect_error('holat: begona o''quvchi urinishni ko''rmaydi', 'authenticated', s2,
      format('select public.get_attempt_state(%L)', a1), 'attempt_not_found');
    r := r || pg_temp.expect_error('holat: anonim — yo''q', 'anon', null,
      format('select public.get_attempt_state(%L)', a1), '');

    aq1 := (st -> 'questions' -> 0 ->> 'id')::uuid;
    aq2 := (st -> 'questions' -> 1 ->> 'id')::uuid;
    o1 := (st -> 'questions' -> 0 -> 'options' -> 0 ->> 'id')::uuid;
    o2 := (st -> 'questions' -> 0 -> 'options' -> 1 ->> 'id')::uuid;
    ox := (st -> 'questions' -> 1 -> 'options' -> 0 ->> 'id')::uuid;

    ------------------------------------------------------------------
    -- 2. Javob saqlash
    ------------------------------------------------------------------
    x := pg_temp.as_user(s1, format('select public.save_answer(%L, %L, 1, %L)', aq1, o1, k1));
    r := r || jsonb_build_object('test', 'saqlash: birinchi javob saved', 'ok', x ->> 'status' = 'saved', 'detail', x::text);
    r := r || jsonb_build_object('test', 'saqlash: javobda baholash ma''lumoti yo''q',
      'ok', (select array_agg(k order by k) from jsonb_object_keys(x) k) = array['clientSeq', 'optionId', 'serverNow', 'status'],
      'detail', x::text);
    x := pg_temp.as_user(s1, format('select public.save_answer(%L, %L, 1, %L)', aq1, o1, k1));
    r := r || jsonb_build_object('test', 'saqlash: o''sha idempotency kaliti — duplicate', 'ok', x ->> 'status' = 'duplicate', 'detail', x::text);
    x := pg_temp.as_user(s1, format('select public.save_answer(%L, %L, 1, %L)', aq1, o2, gen_random_uuid()));
    select selected_option_id::text into v_txt from public.student_answers where attempt_question_id = aq1;
    r := r || jsonb_build_object('test', 'saqlash: eskirgan client_seq e''tiborsiz (stale), javob o''zgarmaydi',
      'ok', x ->> 'status' = 'stale' and v_txt = o1::text, 'detail', x::text);
    x := pg_temp.as_user(s1, format('select public.save_answer(%L, %L, 5, %L)', aq1, o2, gen_random_uuid()));
    select selected_option_id::text into v_txt from public.student_answers where attempt_question_id = aq1;
    r := r || jsonb_build_object('test', 'saqlash: yangiroq client_seq — javob almashadi',
      'ok', x ->> 'status' = 'saved' and v_txt = o2::text, 'detail', x::text);
    x := pg_temp.as_user(s1, format('select public.save_answer(%L, null, 6, %L)', aq1, gen_random_uuid()));
    select count(*) into v_cnt from public.student_answers where attempt_question_id = aq1 and selected_option_id is null;
    r := r || jsonb_build_object('test', 'saqlash: javobni tozalash (null) ham saqlanadi', 'ok', x ->> 'status' = 'saved' and v_cnt = 1, 'detail', x::text);
    perform pg_temp.as_user(s1, format('select public.save_answer(%L, %L, 7, %L)', aq1, o1, gen_random_uuid()));
    r := r || pg_temp.expect_error('saqlash: boshqa savolning varianti rad etiladi', 'authenticated', s1,
      format('select public.save_answer(%L, %L, 8, %L)', aq1, ox, gen_random_uuid()), 'invalid_option');
    r := r || pg_temp.expect_error('saqlash: client_seq 0 — noto''g''ri so''rov', 'authenticated', s1,
      format('select public.save_answer(%L, %L, 0, %L)', aq1, o1, gen_random_uuid()), 'invalid_input');
    r := r || pg_temp.expect_error('saqlash: begona o''quvchi boshqaning savoliga yoza olmaydi', 'authenticated', s2,
      format('select public.save_answer(%L, %L, 9, %L)', aq1, o1, gen_random_uuid()), 'attempt_not_found');
    r := r || pg_temp.run_check('saqlash: jadvalga to''g''ridan-to''g''ri yozib bo''lmaydi', 'authenticated', s1,
      format('update public.student_answers set selected_option_id = %L where attempt_question_id = %L', o2, aq1), -1);
    r := r || pg_temp.run_check('saqlash: o''quvchi kalitlar jadvalini o''qiy olmaydi', 'authenticated', s1,
      'select count(*) from public.question_answer_keys', 0);

    ------------------------------------------------------------------
    -- 3. Heartbeat va ikki qurilma
    ------------------------------------------------------------------
    x := pg_temp.as_user(s1, format('select public.attempt_heartbeat(%L, %L)', a1, 'sessiya-AAAA'));
    r := r || jsonb_build_object('test', 'heartbeat: birinchi qurilma — ogohlantirish yo''q, server vaqti qaytadi',
      'ok', not (x ->> 'conflict')::boolean and (x ->> 'serverNow') is not null and x ->> 'status' = 'in_progress', 'detail', x::text);
    x := pg_temp.as_user(s1, format('select public.attempt_heartbeat(%L, %L)', a1, 'sessiya-BBBB'));
    r := r || jsonb_build_object('test', 'heartbeat: ikkinchi qurilma — ogohlantiriladi', 'ok', (x ->> 'conflict')::boolean, 'detail', x::text);
    x := pg_temp.as_user(s1, format('select public.attempt_heartbeat(%L, %L)', a1, 'sessiya-AAAA'));
    r := r || jsonb_build_object('test', 'heartbeat: birinchi qurilma ham ogohlantiriladi', 'ok', (x ->> 'conflict')::boolean, 'detail', x::text);
    perform pg_temp.as_user(s1, format('select public.attempt_heartbeat(%L, %L)', a1, 'sessiya-BBBB'));
    select count(*) into v_cnt from public.attempt_events where attempt_id = a1 and type = 'session_conflict';
    r := r || jsonb_build_object('test', 'heartbeat: to''qnashuv jurnalga bir marta yozildi', 'ok', v_cnt = 1, 'detail', format('%s ta', v_cnt));
    r := r || pg_temp.expect_error('heartbeat: begona urinish', 'authenticated', s2,
      format('select public.attempt_heartbeat(%L, %L)', a1, 'sessiya-CCCC'), 'attempt_not_found');

    ------------------------------------------------------------------
    -- 4. Anti-cheat
    ------------------------------------------------------------------
    k1 := gen_random_uuid();
    x := pg_temp.as_user(s1, format('select public.log_attempt_event(%L, ''focus_lost'', %L, now())', a1, k1));
    r := r || jsonb_build_object('test', 'anti-cheat: yoqilgan imtihonda oyna almashish yoziladi', 'ok', (x ->> 'logged')::boolean, 'detail', x::text);
    x := pg_temp.as_user(s1, format('select public.log_attempt_event(%L, ''focus_lost'', %L, now())', a1, k1));
    select focus_lost_count into v_cnt from public.exam_attempts where id = a1;
    r := r || jsonb_build_object('test', 'anti-cheat: takroriy kalit ikki marta sanalmaydi', 'ok', not (x ->> 'logged')::boolean and v_cnt = 1,
      'detail', format('hisob %s', v_cnt));
    x := pg_temp.as_user(s2, format('select public.log_attempt_event(%L, ''focus_lost'', %L, now())', a2, gen_random_uuid()));
    r := r || jsonb_build_object('test', 'anti-cheat: o''chiq imtihonda yozilmaydi', 'ok', not (x ->> 'logged')::boolean, 'detail', x::text);
    r := r || pg_temp.expect_error('anti-cheat: faqat focus_lost turi', 'authenticated', s1,
      format('select public.log_attempt_event(%L, ''submit'', %L)', a1, gen_random_uuid()), 'invalid_input');
    r := r || pg_temp.run_check('anti-cheat: o''quvchi hodisalar jurnalini ko''rmaydi', 'authenticated', s1,
      'select count(*) from public.attempt_events', 0);
    r := r || pg_temp.run_check('anti-cheat: o''qituvchi ko''radi (to''qnashuv + oyna)', 'authenticated', tg,
      format('select count(*) from public.attempt_events where attempt_id = %L', a1), 2);
    r := r || pg_temp.run_check('anti-cheat: o''qituvchi imtihon kartasida belgi', 'authenticated', tg,
      format('select ((public.get_exam(%L) -> ''stats'' ->> ''focusFlagged'')::int + (public.get_exam(%L) ->> ''antiCheat'')::boolean::int)', ea, ea), 2);

    ------------------------------------------------------------------
    -- 5. Vaqt tugashi: rad etish + avto-topshirish (server vaqti)
    ------------------------------------------------------------------
    update public.exam_attempts set started_at = now() - interval '2 hours', deadline_at = now() - interval '1 hour' where id = a1;
    x := pg_temp.as_user(s1, format('select public.save_answer(%L, %L, 50, %L)', aq2, ox, gen_random_uuid()));
    select count(*) into v_cnt from public.student_answers where attempt_question_id = aq2;
    r := r || jsonb_build_object('test', 'vaqt tugagach yangi javob rad etiladi (time_up)', 'ok', x ->> 'status' = 'time_up' and v_cnt = 0, 'detail', x::text);
    select count(*) into v_cnt from public.exam_attempts t join public.exam_results er on er.attempt_id = t.id
     where t.id = a1 and t.status = 'graded' and t.auto_submitted;
    r := r || jsonb_build_object('test', 'vaqt tugagach urinish avto-topshirildi va serverda baholandi', 'ok', v_cnt = 1, 'detail', format('%s', v_cnt));
    st := pg_temp.as_user(s1, format('select public.get_attempt_state(%L)', a1));
    r := r || jsonb_build_object('test', 'topshirilgandan keyin savollar/javoblar qaytmaydi',
      'ok', st ->> 'status' = 'submitted' and jsonb_array_length(st -> 'questions') = 0 and jsonb_array_length(st -> 'answers') = 0,
      'detail', st ->> 'status');
    x := pg_temp.as_user(s1, format('select public.save_answer(%L, %L, 60, %L)', aq1, o2, gen_random_uuid()));
    select selected_option_id::text into v_txt from public.student_answers where attempt_question_id = aq1;
    r := r || jsonb_build_object('test', 'topshirilgandan keyin tahrir yo''q', 'ok', x ->> 'status' in ('time_up', 'closed') and v_txt = o1::text, 'detail', x::text);

    ------------------------------------------------------------------
    -- 6. Qo'lda topshirish (idempotent) va ball serverda
    ------------------------------------------------------------------
    st := pg_temp.as_user(s2, format('select public.get_attempt_state(%L)', a2));
    select (oo ->> 'id')::uuid into o1
      from jsonb_array_elements(st -> 'questions' -> 0 -> 'options') oo
      join public.question_answer_keys k on k.correct_option_id = (oo ->> 'id')::uuid;
    perform pg_temp.as_user(s2, format('select public.save_answer(%L, %L, 1, %L)', st -> 'questions' -> 0 ->> 'id', o1, gen_random_uuid()));
    x := pg_temp.as_user(s2, format('select public.submit_attempt(%L)', a2));
    r := r || jsonb_build_object('test', 'topshirish: birinchi chaqiriq', 'ok', x ->> 'status' = 'submitted' and not (x ->> 'alreadySubmitted')::boolean
      and not (x ->> 'autoSubmitted')::boolean, 'detail', x::text);
    x := pg_temp.as_user(s2, format('select public.submit_attempt(%L)', a2));
    r := r || jsonb_build_object('test', 'topshirish: takror — idempotent', 'ok', (x ->> 'alreadySubmitted')::boolean, 'detail', x::text);
    select count(*) into v_cnt from public.exam_results where attempt_id = a2 and score = 1 and correct_count = 1 and unanswered_count = 2;
    r := r || jsonb_build_object('test', 'topshirish: ball serverda (1 to''g''ri, 2 javobsiz)', 'ok', v_cnt = 1, 'detail', format('%s', v_cnt));
    st := pg_temp.as_user(s2, format('select public.get_attempt_state(%L)', a2));
    r := r || jsonb_build_object('test', 'natija: ko''rinish qoidasi bo''yicha qaytadi (full)', 'ok', (st -> 'result' ->> 'score')::numeric = 1, 'detail', (st -> 'result')::text);
    update public.exams set result_visibility = 'none' where id = eb;
    st := pg_temp.as_user(s2, format('select public.get_attempt_state(%L)', a2));
    r := r || jsonb_build_object('test', 'natija: "ko''rsatilmaydi" rejimida ball yo''q', 'ok', st -> 'result' = 'null'::jsonb, 'detail', (st -> 'result')::text);

    ------------------------------------------------------------------
    -- 7. Deadline = min(boshlanish + davomiylik, tugash vaqti); cron avto-topshiradi
    ------------------------------------------------------------------
    x := pg_temp.as_user(s2, format('select public.start_exam_attempt(%L)', ee));
    a3 := (x ->> 'attemptId')::uuid;
    select count(*) into v_cnt from public.exam_attempts t join public.exams e on e.id = t.exam_id
     where t.id = a3 and t.deadline_at = e.end_at;
    r := r || jsonb_build_object('test', 'deadline: imtihon tugash vaqtidan oshmaydi (30 daq > 10 daq qolgan)', 'ok', v_cnt = 1, 'detail', x ->> 'deadlineAt');
    update public.exam_attempts set started_at = now() - interval '2 hours', deadline_at = now() - interval '1 minute' where id = a3;
    perform public.sync_exam_statuses();
    select count(*) into v_cnt from public.exam_attempts where id = a3 and status = 'graded' and auto_submitted;
    r := r || jsonb_build_object('test', 'cron: brauzer yopilgan bo''lsa ham muddati o''tgan urinish avto-topshiriladi', 'ok', v_cnt = 1, 'detail', format('%s', v_cnt));

    a4 := (pg_temp.as_user(s1, format('select public.start_exam_attempt(%L)', ee)) ->> 'attemptId')::uuid;
    update public.exam_attempts set started_at = now() - interval '2 hours', deadline_at = now() - interval '1 minute' where id = a4;
    update public.exams set max_attempts = 2 where id = ee;
    perform pg_temp.as_user(s1, format('select public.start_exam_attempt(%L)', ee));
    select count(*) into v_cnt from public.exam_attempts where id = a4 and status = 'graded' and auto_submitted;
    r := r || jsonb_build_object('test', 'start: muddati o''tgan ochiq urinish baholanib yopiladi (expired qolmaydi)', 'ok', v_cnt = 1, 'detail', format('%s', v_cnt));

    r := r || pg_temp.run_check('ichki funksiyalar o''quvchiga yopiq (finalize_attempt)', 'authenticated', s1,
      format('select private.finalize_attempt(%L, false)', a4), -1);
    r := r || pg_temp.run_check('ichki funksiyalar o''quvchiga yopiq (grade_attempt)', 'authenticated', s1,
      format('select public.grade_attempt(%L)', a4), -1);

    raise exception using errcode = 'P0001', message = 'ROLLBACK_FIXTURES';
  exception
    when raise_exception then
      if sqlerrm <> 'ROLLBACK_FIXTURES' then raise; end if;
  end;

  insert into take_results (n, test, ok, detail)
  select ord, x2 ->> 'test', (x2 ->> 'ok')::boolean, x2 ->> 'detail'
  from unnest(r) with ordinality as t(x2, ord);
end
$test$;

select '== JAMI ==' as test,
       format('%s / %s o''tdi', count(*) filter (where ok), count(*)) as natija,
       case when bool_and(ok) then '✅ HAMMASI YASHIL' else '❌ XATO BOR' end as izoh,
       0 as tartib, 0 as n
from take_results
union all
select format('%s. %s', n, test),
       case when ok then '✅ PASS' else '❌ FAIL' end,
       detail,
       case when ok then 2 else 1 end,
       n
from take_results
order by tartib, n;
