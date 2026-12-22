-- =====================================================================
-- EduTest Pro — natijalar, analitika va bildirishnomalar testlari (9-bosqich)
--
-- Ishga tushirish: Supabase Dashboard → SQL Editor → shu faylni to'liq qo'yib → Run
--   (yoki: psql "$DATABASE_URL" -f supabase/tests/results_test.sql)
--
-- 30 o'quvchi (2 sinf) haqiqiy RPC'lar orqali imtihon topshiradi: boshlash → javoblar → topshirish.
-- Javoblar oldindan belgilangan qoida bo'yicha, shuning uchun statistika, qiyinlik (p),
-- diskriminatsiya (D) va distraktor sonlari aniq tekshiriladi. Oxirida hammasi ROLLBACK.
-- =====================================================================

drop table if exists pg_temp.res_results;
create temp table res_results (n integer, test text, ok boolean, detail text);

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

-- O'quvchi i (1..30) uchun javob qoidasi: bankdagi j-savolga (1..5) to'g'ri javob, agar i > chegara[j].
-- Chegaralar: 3, 10, 15, 20, 27 → to'g'ri javoblar soni i ga qarab o'sadi (yuqori/past guruh aniq).
-- Xato javob: toq i — A variant, juft i — C variant (D hech qachon tanlanmaydi). 1-o'quvchi javob bermaydi.
create or replace function pg_temp.answer_rule(p_uid uuid, p_attempt uuid, p_i integer) returns void
language plpgsql as $$
declare
  aq     record;
  j      integer;
  v_opt  uuid;
  seq    bigint := 1;
  limits integer[] := array[3, 10, 15, 20, 27];
begin
  if p_i = 1 then return; end if;
  for aq in select a.id, a.question_id from public.attempt_questions a where a.attempt_id = p_attempt loop
    select substring(q.text from 'Analiz savoli (\d)')::integer into j from public.questions q where q.id = aq.question_id;
    if p_i > limits[j] then
      select k.correct_option_id into v_opt from public.question_answer_keys k where k.question_id = aq.question_id;
    else
      select o.id into v_opt from public.question_options o
       where o.question_id = aq.question_id and o.position = case when p_i % 2 = 1 then 1 else 3 end;
    end if;
    perform pg_temp.as_user(p_uid, format('select public.save_answer(%L, %L, %s, %L)', aq.id, v_opt, seq, gen_random_uuid()));
    seq := seq + 1;
  end loop;
end;
$$;

do $test$
declare
  r      jsonb[] := '{}';
  x      jsonb;
  y      jsonb;
  org    uuid := gen_random_uuid();
  tg     uuid := gen_random_uuid();
  t2     uuid := gen_random_uuid();
  s      uuid[] := '{}';
  ca     uuid := gen_random_uuid();
  cb     uuid := gen_random_uuid();
  bk     uuid := gen_random_uuid();
  ex     uuid := gen_random_uuid();   -- asosiy imtihon: 5 savol x 2 ball, o'tish 60%
  ee     uuid := gen_random_uuid();   -- bo'sh imtihon (natijasiz)
  er     uuid := gen_random_uuid();   -- 30 daqiqadan keyin boshlanadi (A sinf) — eslatma
  er2    uuid := gen_random_uuid();   -- 75 daqiqadan keyin (B sinf); keyin 45 ga suriladi — cron eslatmasi
  efar   uuid := gen_random_uuid();   -- 3 soatdan keyin — eslatma YO'Q
  q      uuid;
  i      integer;
  aid    uuid;
  a30    uuid;
  aq1    uuid;
  aq2    uuid;
  v_cnt  integer;
  v_num  numeric;
  v_txt  text;
begin
  begin
    ------------------------------------------------------------------
    -- FIXTURE: 30 o'quvchi (2 sinf), 5 savollik imtihon
    ------------------------------------------------------------------
    for i in 1..30 loop s := s || gen_random_uuid(); end loop;
    insert into public.organizations (id, name, slug) values (org, 'Natija test', 'res-' || substr(org::text, 1, 8));
    insert into auth.users (id, aud, role, email, created_at, updated_at)
    select u, 'authenticated', 'authenticated', u::text || '@res.test', now(), now()
      from unnest(array[tg, t2] || s) u;
    insert into public.profiles (id, organization_id, login, full_name, first_name, last_name)
    select u, org, 'res.s' || lpad(n::text, 2, '0'),
           'Familiya' || lpad(n::text, 2, '0') || ' Ism' || n, 'Ism' || n, 'Familiya' || lpad(n::text, 2, '0')
      from unnest(s) with ordinality t(u, n);
    insert into public.profiles (id, organization_id, login, full_name) values
      (tg, org, 'res.teacher', 'Natija O''qituvchi'), (t2, org, 'res.teacher2', 'Begona O''qituvchi');
    insert into public.organization_members (organization_id, user_id, role) select org, u, 'student' from unnest(s) u;
    insert into public.organization_members (organization_id, user_id, role) values (org, tg, 'teacher'), (org, t2, 'teacher');
    insert into public.classes (id, organization_id, name, academic_year, teacher_id) values
      (ca, org, '9-A', '2026-2027', tg), (cb, org, '9-B', '2026-2027', tg);
    insert into public.class_students (class_id, student_id)
    select case when n <= 15 then ca else cb end, u from unnest(s) with ordinality t(u, n);
    insert into public.question_banks (id, organization_id, owner_id, title) values (bk, org, tg, 'Analiz banki');
    for i in 1..5 loop
      q := gen_random_uuid();
      insert into public.questions (id, bank_id, text, points) values (q, bk, 'Analiz savoli ' || i, 1);
      insert into public.question_options (question_id, position, text)
      select q, p, chr(64 + p) || '-javob ' || i from generate_series(1, 4) p;
      insert into public.question_answer_keys (question_id, correct_option_id, explanation)
      select q, o.id, 'Izoh ' || i from public.question_options o where o.question_id = q and o.position = 2;
    end loop;
    insert into public.exams (id, organization_id, bank_id, created_by, title, status, duration_minutes,
                              start_at, end_at, question_count, question_points, max_attempts, pass_percent,
                              result_visibility, answers_visibility) values
      (ex,   org, bk, tg, 'Analiz imtihoni', 'active', 30, now() - interval '2 hours', now() + interval '1 day', 5, 2, 1, 60, 'full', 'never'),
      (ee,   org, bk, tg, 'Bo''sh imtihon',  'active', 30, now() - interval '2 hours', now() + interval '1 day', 5, 2, 1, 60, 'full', 'never'),
      (er,   org, bk, tg, 'Eslatma A',       'scheduled', 30, now() + interval '30 minutes', now() + interval '1 day', 5, 2, 1, 60, 'full', 'never'),
      (er2,  org, bk, tg, 'Eslatma B',       'scheduled', 30, now() + interval '75 minutes', now() + interval '1 day', 5, 2, 1, 60, 'full', 'never'),
      (efar, org, bk, tg, 'Uzoq imtihon',    'scheduled', 30, now() + interval '3 hours', now() + interval '1 day', 5, 2, 1, 60, 'full', 'never');
    insert into public.exam_assignments (exam_id, class_id) values
      (ex, ca), (ex, cb), (ee, ca), (er, ca), (er2, cb), (efar, ca);

    -- 30 o'quvchi: boshlash → javoblar (qoida bo'yicha) → topshirish. 2-o'quvchi vaqtni o'tkazib yuboradi.
    for i in 1..30 loop
      aid := (pg_temp.as_user(s[i], format('select public.start_exam_attempt(%L)', ex)) ->> 'attemptId')::uuid;
      perform pg_temp.answer_rule(s[i], aid, i);
      if i = 30 then
        a30 := aid;
        update public.exam_attempts set started_at = now() - interval '20 minutes' where id = aid;
        select a.id into aq1 from public.attempt_questions a where a.attempt_id = aid and a.position = 1;
        select a.id into aq2 from public.attempt_questions a where a.attempt_id = aid and a.position = 2;
        -- Savol vaqtlari: jami soniyalar; haqiqiy o'tgan vaqtdan (20 daq = 1200 s) oshmaydi.
        perform pg_temp.as_user(s[i], format($q$select public.attempt_heartbeat(%L, 'sessiya-30-abc',
          jsonb_build_object(%L, 120, %L, 999999, 'yaroqsiz-kalit', 5))$q$, aid, aq1, aq2));
        -- Qayta (kamroq qiymat) — saqlangan qiymat kamaymaydi (MAX).
        perform pg_temp.as_user(s[i], format($q$select public.attempt_heartbeat(%L, 'sessiya-30-abc',
          jsonb_build_object(%L, 60, %L, -5))$q$, aid, aq1, aq2));
      end if;
      if i = 2 then
        update public.exam_attempts set started_at = now() - interval '40 minutes',
                                        deadline_at = now() - interval '10 minutes' where id = aid;
      end if;
      perform pg_temp.as_user(s[i], format('select public.submit_attempt(%L)', aid));
    end loop;

    ------------------------------------------------------------------
    -- 1. Ro'yxat, statistika
    ------------------------------------------------------------------
    x := pg_temp.as_user(tg, $q$select public.teacher_results('{}'::jsonb)$q$);
    r := r || jsonb_build_object('test', 'ro''yxat: 30 natija, standart sahifa 20 qator, raqam 1..20',
      'ok', (x ->> 'total')::integer = 30 and jsonb_array_length(x -> 'rows') = 20
            and (x -> 'rows' -> 0 ->> 'n')::integer = 1 and (x -> 'rows' -> 19 ->> 'n')::integer = 20,
      'detail', format('jami %s, qator %s', x ->> 'total', jsonb_array_length(x -> 'rows')));
    r := r || jsonb_build_object('test', 'statistika: min 0, max 10, o''rtacha 5.00 ball / 50.00%, 15 o''tdi',
      'ok', (x -> 'stats' ->> 'minScore')::numeric = 0 and (x -> 'stats' ->> 'maxScore')::numeric = 10
            and (x -> 'stats' ->> 'avgScore')::numeric = 5 and (x -> 'stats' ->> 'avgPercent')::numeric = 50
            and (x -> 'stats' ->> 'minPercent')::numeric = 0 and (x -> 'stats' ->> 'maxPercent')::numeric = 100
            and (x -> 'stats' ->> 'passed')::integer = 15,
      'detail', (x -> 'stats')::text);
    r := r || jsonb_build_object('test', 'qator: ism, familiya, sinf, imtihon, sanoqlar, ball, foiz, vaqt, topshirilgan',
      'ok', (select bool_and(e ? 'firstName' and e ? 'lastName' and e ->> 'className' in ('9-A', '9-B')
                             and e ->> 'examTitle' = 'Analiz imtihoni'
                             and (e ->> 'correct')::integer + (e ->> 'wrong')::integer + (e ->> 'unanswered')::integer = 5
                             and e ? 'score' and e ? 'percent' and e ? 'timeSpentSeconds' and e ->> 'submittedAt' is not null)
               from jsonb_array_elements(x -> 'rows') e),
      'detail', left((x -> 'rows' -> 0)::text, 150));
    select string_agg(k, ',' order by k) into v_txt from jsonb_object_keys(x -> 'rows' -> 0) k;
    r := r || jsonb_build_object('test', 'qator: to''g''ri javob kaliti yoki izoh maydoni YO''Q',
      'ok', position('correctOption' in v_txt) = 0 and position('explanation' in v_txt) = 0, 'detail', v_txt);

    ------------------------------------------------------------------
    -- 2. Sahifalash, saralash, qidiruv, filter
    ------------------------------------------------------------------
    x := pg_temp.as_user(tg, $q$select public.teacher_results('{"page": 2, "pageSize": 10, "sort": "percent", "dir": "desc"}')$q$);
    r := r || jsonb_build_object('test', 'sahifalash: 2-sahifa (10 tadan) — 11..20-qatorlar',
      'ok', jsonb_array_length(x -> 'rows') = 10 and (x -> 'rows' -> 0 ->> 'n')::integer = 11
            and (x -> 'rows' -> 9 ->> 'n')::integer = 20 and (x ->> 'total')::integer = 30,
      'detail', format('%s..%s', x -> 'rows' -> 0 ->> 'n', x -> 'rows' -> 9 ->> 'n'));
    x := pg_temp.as_user(tg, $q$select public.teacher_results('{"sort": "percent", "dir": "desc", "pageSize": 30}')$q$);
    r := r || jsonb_build_object('test', 'saralash: foiz kamayish bo''yicha — 100% dan 0% gacha, tartib buzilmagan',
      'ok', (x -> 'rows' -> 0 ->> 'percent')::numeric = 100 and (x -> 'rows' -> 29 ->> 'percent')::numeric = 0
            and (select bool_and((a ->> 'percent')::numeric >= (b ->> 'percent')::numeric)
                   from generate_series(0, 28) g, lateral (select x -> 'rows' -> g as a, x -> 'rows' -> (g + 1) as b) z),
      'detail', format('%s .. %s', x -> 'rows' -> 0 ->> 'percent', x -> 'rows' -> 29 ->> 'percent'));
    x := pg_temp.as_user(tg, $q$select public.teacher_results('{"sort": "student", "dir": "asc", "pageSize": 3}')$q$);
    y := pg_temp.as_user(tg, $q$select public.teacher_results('{"sort": "student", "dir": "desc", "pageSize": 3}')$q$);
    r := r || jsonb_build_object('test', 'saralash: familiya A→Z va Z→A',
      'ok', x -> 'rows' -> 0 ->> 'lastName' = 'Familiya01' and x -> 'rows' -> 1 ->> 'lastName' = 'Familiya02'
            and y -> 'rows' -> 0 ->> 'lastName' = 'Familiya30',
      'detail', format('%s / %s', x -> 'rows' -> 0 ->> 'lastName', y -> 'rows' -> 0 ->> 'lastName'));
    x := pg_temp.as_user(tg, $q$select public.teacher_results('{"sort": "class", "dir": "asc", "pageSize": 30}')$q$);
    r := r || jsonb_build_object('test', 'saralash: sinf bo''yicha (9-A avval, 9-B keyin)',
      'ok', x -> 'rows' -> 0 ->> 'className' = '9-A' and x -> 'rows' -> 14 ->> 'className' = '9-A'
            and x -> 'rows' -> 15 ->> 'className' = '9-B',
      'detail', format('%s, %s, %s', x -> 'rows' -> 0 ->> 'className', x -> 'rows' -> 14 ->> 'className', x -> 'rows' -> 15 ->> 'className'));
    x := pg_temp.as_user(tg, $q$select public.teacher_results('{"q": "familiya07"}')$q$);
    r := r || jsonb_build_object('test', 'qidiruv: familiya (katta-kichik harf farqsiz) — 1 ta',
      'ok', (x ->> 'total')::integer = 1 and x -> 'rows' -> 0 ->> 'firstName' = 'Ism7', 'detail', x ->> 'total');
    x := pg_temp.as_user(tg, $q$select public.teacher_results('{"q": "res.s1"}')$q$);
    r := r || jsonb_build_object('test', 'qidiruv: login bo''yicha (res.s1 → s10..s19) — 10 ta',
      'ok', (x ->> 'total')::integer = 10, 'detail', x ->> 'total');
    x := pg_temp.as_user(tg, $q$select public.teacher_results('{"q": "%"}')$q$);
    r := r || jsonb_build_object('test', 'qidiruv: maxsus belgi (%) shablon emas, oddiy matn — 0 ta',
      'ok', (x ->> 'total')::integer = 0, 'detail', x ->> 'total');
    x := pg_temp.as_user(tg, format('select public.teacher_results(%L)', jsonb_build_object('classId', ca)));
    r := r || jsonb_build_object('test', 'filter: 9-A sinf — 15 ta, hammasi 9-A',
      'ok', (x ->> 'total')::integer = 15
            and (select bool_and(e ->> 'className' = '9-A') from jsonb_array_elements(x -> 'rows') e),
      'detail', x ->> 'total');
    x := pg_temp.as_user(tg, $q$select public.teacher_results('{"status": "passed"}')$q$);
    y := pg_temp.as_user(tg, $q$select public.teacher_results('{"status": "failed"}')$q$);
    r := r || jsonb_build_object('test', 'filter: holat o''tdi 15 / o''tmadi 15',
      'ok', (x ->> 'total')::integer = 15 and (y ->> 'total')::integer = 15
            and (x -> 'stats' ->> 'minPercent')::numeric >= 60 and (y -> 'stats' ->> 'maxPercent')::numeric < 60,
      'detail', format('%s / %s', x ->> 'total', y ->> 'total'));
    x := pg_temp.as_user(tg, $q$select public.teacher_results('{"status": "expired"}')$q$);
    r := r || jsonb_build_object('test', 'filter: vaqt tugagan (avto-topshirilgan) — 1 ta',
      'ok', (x ->> 'total')::integer = 1 and (x -> 'rows' -> 0 ->> 'autoSubmitted')::boolean
            and x -> 'rows' -> 0 ->> 'lastName' = 'Familiya02',
      'detail', x ->> 'total');
    x := pg_temp.as_user(tg, format('select public.teacher_results(%L)',
      jsonb_build_object('examId', ee, 'classId', ca, 'status', 'passed')));
    y := pg_temp.as_user(tg, format('select public.teacher_results(%L)', jsonb_build_object('examId', ex, 'classId', cb, 'status', 'passed')));
    r := r || jsonb_build_object('test', 'filter: imtihon + sinf + holat birga (bo''sh imtihon 0; asosiy, 9-B, o''tdi 15)',
      'ok', (x ->> 'total')::integer = 0 and (x -> 'stats' ->> 'avgScore') is null and (y ->> 'total')::integer = 15,
      'detail', format('%s / %s', x ->> 'total', y ->> 'total'));
    x := pg_temp.as_user(tg, $q$select public.teacher_results('{"pageSize": 5000, "sort": "drop table", "dir": "x", "page": "abc", "classId": "1 or 1=1"}')$q$);
    r := r || jsonb_build_object('test', 'noto''g''ri parametrlar: xavfsiz standartga tushadi (1000 qator chegarasi)',
      'ok', (x ->> 'pageSize')::integer = 1000 and x ->> 'sort' = 'submitted' and x ->> 'dir' = 'desc'
            and (x ->> 'page')::integer = 1 and (x ->> 'total')::integer = 30,
      'detail', format('size %s, sort %s', x ->> 'pageSize', x ->> 'sort'));

    ------------------------------------------------------------------
    -- 3. Huquqlar
    ------------------------------------------------------------------
    x := pg_temp.as_user(t2, $q$select public.teacher_results('{}'::jsonb)$q$);
    r := r || jsonb_build_object('test', 'begona o''qituvchi: boshqaning natijalari 0 ta',
      'ok', (x ->> 'total')::integer = 0, 'detail', x ->> 'total');
    x := pg_temp.as_user(s[5], $q$select public.teacher_results('{}'::jsonb)$q$);
    r := r || jsonb_build_object('test', 'o''quvchi: o''qituvchi ro''yxatidan hech narsa olmaydi',
      'ok', (x ->> 'total')::integer = 0, 'detail', x ->> 'total');
    r := r || pg_temp.expect_error('anonim: natijalar ro''yxati yopiq', 'anon', null,
      $q$select public.teacher_results('{}'::jsonb)$q$, '');
    x := pg_temp.as_user(t2, 'select public.teacher_results_filters()');
    y := pg_temp.as_user(tg, 'select public.teacher_results_filters()');
    r := r || jsonb_build_object('test', 'filtr variantlari: o''qituvchi o''z 5 imtihoni va 2 sinfini ko''radi, begona — hech narsa',
      'ok', jsonb_array_length(y -> 'exams') = 5 and jsonb_array_length(y -> 'classes') = 2
            and jsonb_array_length(x -> 'exams') = 0 and jsonb_array_length(x -> 'classes') = 0,
      'detail', format('%s/%s vs %s/%s', jsonb_array_length(y -> 'exams'), jsonb_array_length(y -> 'classes'),
                       jsonb_array_length(x -> 'exams'), jsonb_array_length(x -> 'classes')));

    ------------------------------------------------------------------
    -- 4. Batafsil natija va savol vaqtlari
    ------------------------------------------------------------------
    x := pg_temp.as_user(tg, format('select public.teacher_attempt_detail(%L)', a30));
    r := r || jsonb_build_object('test', 'batafsil: 5 savol — matn, o''quvchi javobi, to''g''ri javob, natija, izoh',
      'ok', jsonb_array_length(x -> 'items') = 5 and x ->> 'lastName' = 'Familiya30' and x ->> 'className' = '9-B'
            and (select bool_and(e ->> 'text' like 'Analiz savoli %' and e ->> 'selectedOptionId' = e ->> 'correctOptionId'
                                 and (e ->> 'isCorrect')::boolean and e ->> 'explanation' like 'Izoh %'
                                 and jsonb_array_length(e -> 'options') = 4)
                   from jsonb_array_elements(x -> 'items') e)
            and (x -> 'result' ->> 'percent')::numeric = 100,
      'detail', format('%s savol, %s%%', jsonb_array_length(x -> 'items'), x -> 'result' ->> 'percent'));
    r := r || jsonb_build_object('test', 'savol vaqti: 120 s saqlandi, kichikroq qayta yuborish kamaytirmadi (MAX)',
      'ok', (x -> 'items' -> 0 ->> 'timeSpentSeconds')::integer = 120, 'detail', x -> 'items' -> 0 ->> 'timeSpentSeconds');
    r := r || jsonb_build_object('test', 'savol vaqti: 999999 s → o''tgan vaqt (≈1200 s) bilan cheklandi; manfiy/yaroqsiz e''tiborsiz',
      'ok', (x -> 'items' -> 1 ->> 'timeSpentSeconds')::integer between 1199 and 1210
            and (select count(*) from jsonb_array_elements(x -> 'items') e where (e ->> 'timeSpentSeconds')::integer > 0) = 2,
      'detail', x -> 'items' -> 1 ->> 'timeSpentSeconds');
    perform pg_temp.as_user(s[30], format($q$select public.attempt_heartbeat(%L, 'sessiya-30-abc',
      jsonb_build_object(%L, 1000))$q$, a30, aq1));
    r := r || pg_temp.run_check('savol vaqti: topshirilgandan keyin o''zgarmaydi', null, null,
      format('select time_spent_seconds from public.attempt_questions where id = %L', aq1), 120);
    r := r || pg_temp.expect_error('savol vaqti: obyekt bo''lmagan dwell rad etiladi', 'authenticated', s[30],
      format($q$select public.attempt_heartbeat(%L, 'sessiya-30-abc', '[1,2]'::jsonb)$q$, a30), 'invalid_input');
    r := r || pg_temp.expect_error('batafsil: begona o''qituvchi ko''rmaydi', 'authenticated', t2,
      format('select public.teacher_attempt_detail(%L)', a30), 'attempt_not_found');
    r := r || pg_temp.expect_error('batafsil: o''quvchi o''qituvchi ko''rinishini ocha olmaydi (kalit yo''q)', 'authenticated', s[30],
      format('select public.teacher_attempt_detail(%L)', a30), 'attempt_not_found');

    ------------------------------------------------------------------
    -- 5. Item analysis
    ------------------------------------------------------------------
    x := pg_temp.as_user(tg, format('select public.exam_item_analysis(%L)', ex));
    r := r || jsonb_build_object('test', 'tahlil: 30 urinish, guruh 27% = 8 o''quvchi, 5 savol, o''rtacha 50%',
      'ok', (x ->> 'attempts')::integer = 30 and (x ->> 'groupSize')::integer = 8
            and jsonb_array_length(x -> 'items') = 5 and (x ->> 'avgPercent')::numeric = 50,
      'detail', format('%s / %s / %s', x ->> 'attempts', x ->> 'groupSize', jsonb_array_length(x -> 'items')));
    select jsonb_object_agg(substring(e ->> 'text' from '(\d)$'), e) into y from jsonb_array_elements(x -> 'items') e;
    r := r || jsonb_build_object('test', 'qiyinlik p: 0.900, 0.667, 0.500, 0.333, 0.100 (javoblar qoidasi bo''yicha)',
      'ok', (y -> '1' ->> 'difficulty')::numeric = 0.9 and (y -> '2' ->> 'difficulty')::numeric = 0.667
            and (y -> '3' ->> 'difficulty')::numeric = 0.5 and (y -> '4' ->> 'difficulty')::numeric = 0.333
            and (y -> '5' ->> 'difficulty')::numeric = 0.1,
      'detail', format('%s %s %s %s %s', y -> '1' ->> 'difficulty', y -> '2' ->> 'difficulty', y -> '3' ->> 'difficulty',
                       y -> '4' ->> 'difficulty', y -> '5' ->> 'difficulty'));
    r := r || jsonb_build_object('test', 'diskriminatsiya D: 0.375, 1, 1, 1, 0.375 (yuqori 8 − past 8)',
      'ok', (y -> '1' ->> 'discrimination')::numeric = 0.375 and (y -> '2' ->> 'discrimination')::numeric = 1
            and (y -> '3' ->> 'discrimination')::numeric = 1 and (y -> '4' ->> 'discrimination')::numeric = 1
            and (y -> '5' ->> 'discrimination')::numeric = 0.375,
      'detail', format('%s %s %s %s %s', y -> '1' ->> 'discrimination', y -> '2' ->> 'discrimination',
                       y -> '3' ->> 'discrimination', y -> '4' ->> 'discrimination', y -> '5' ->> 'discrimination'));
    r := r || jsonb_build_object('test', 'distraktor (1-savol): A=1, B(to''g''ri)=27, C=1, D=0, javobsiz=1; D — ishlamaydigan',
      'ok', (y -> '1' -> 'options' -> 0 ->> 'count')::integer = 1 and (y -> '1' -> 'options' -> 1 ->> 'count')::integer = 27
            and (y -> '1' -> 'options' -> 2 ->> 'count')::integer = 1 and (y -> '1' -> 'options' -> 3 ->> 'count')::integer = 0
            and (y -> '1' ->> 'unanswered')::integer = 1
            and y -> '1' ->> 'correctOptionId' = y -> '1' -> 'options' -> 1 ->> 'id'
            and y -> '1' -> 'options' -> 1 ->> 'label' = 'B',
      'detail', (select string_agg(format('%s=%s', o ->> 'label', o ->> 'count'), ' ') from jsonb_array_elements(y -> '1' -> 'options') o));
    r := r || jsonb_build_object('test', 'distraktor (5-savol): yuqori guruhda to''g''ri 3, xato tanlovlar past guruhda',
      'ok', (y -> '5' -> 'options' -> 1 ->> 'upper')::integer = 3 and (y -> '5' -> 'options' -> 1 ->> 'lower')::integer = 0
            and ((y -> '5' -> 'options' -> 0 ->> 'lower')::integer + (y -> '5' -> 'options' -> 2 ->> 'lower')::integer) = 7,
      'detail', (y -> '5' -> 'options')::text);
    r := r || jsonb_build_object('test', 'tahlil tartibi: eng qiyin savol birinchi',
      'ok', (x -> 'items' -> 0 ->> 'difficulty')::numeric = 0.1, 'detail', x -> 'items' -> 0 ->> 'text');
    x := pg_temp.as_user(tg, format('select public.exam_item_analysis(%L)', ee));
    r := r || jsonb_build_object('test', 'tahlil: natijasiz imtihon — bo''sh, xatosiz (guruh 0)',
      'ok', (x ->> 'attempts')::integer = 0 and jsonb_array_length(x -> 'items') = 0 and (x ->> 'groupSize')::integer = 0,
      'detail', x::text);
    r := r || pg_temp.expect_error('tahlil: begona o''qituvchi ocha olmaydi', 'authenticated', t2,
      format('select public.exam_item_analysis(%L)', ex), 'exam_not_found');

    ------------------------------------------------------------------
    -- 6. Bildirishnomalar
    ------------------------------------------------------------------
    update public.exams set status = 'completed', end_at = now() where id = ex;
    update public.exams set status = 'active' where id = ex;
    update public.exams set status = 'completed' where id = ex;
    select count(*) into v_cnt from public.notifications where user_id = tg and type = 'exam_completed';
    r := r || jsonb_build_object('test', 'bildirishnoma: imtihon yakunlandi — o''qituvchiga bitta (qayta yakunlansa ham)',
      'ok', v_cnt = 1 and (select n.link from public.notifications n where n.user_id = tg and n.type = 'exam_completed')
                          = '/teacher/results?exam=' || ex,
      'detail', format('%s ta', v_cnt));
    v_cnt := private.send_exam_reminders();
    select count(*) into v_cnt from public.notifications where dedupe_key = 'exam_reminder:' || er;
    r := r || jsonb_build_object('test', 'eslatma: 30 daqiqadan keyingi imtihon — 9-A ning 15 o''quvchisiga (75 daq va 3 soatlikka hali yo''q)',
      'ok', v_cnt = 15 and not exists (select 1 from public.notifications where dedupe_key = 'exam_reminder:' || efar)
            and not exists (select 1 from public.notifications where dedupe_key = 'exam_reminder:' || er2),
      'detail', format('%s ta', v_cnt));
    perform private.send_exam_reminders();
    select count(*) into v_cnt from public.notifications where dedupe_key = 'exam_reminder:' || er;
    r := r || jsonb_build_object('test', 'eslatma: qayta ishga tushirish takrorlamaydi (hamon 15)', 'ok', v_cnt = 15,
      'detail', format('%s ta', v_cnt));
    update public.exams set start_at = now() + interval '45 minutes' where id = er2;
    perform public.sync_exam_statuses();
    r := r || pg_temp.run_check('eslatma: cron (sync_exam_statuses) 45 daqiqalik imtihon uchun 9-B ga yubordi', null, null,
      format('select count(*) from public.notifications where dedupe_key = %L', 'exam_reminder:' || er2), 15);
    r := r || pg_temp.run_check('eslatma: matnda Toshkent vaqti', null, null,
      format($q$select count(*) from public.notifications where dedupe_key = %L and user_id = %L
               and body like %L$q$, 'exam_reminder:' || er, s[1],
             '%' || to_char((select start_at from public.exams where id = er) at time zone 'Asia/Tashkent', 'HH24:MI') || '%'), 1);
    r := r || pg_temp.run_check('RLS: o''quvchi faqat o''z bildirishnomasini ko''radi (1 ta)', 'authenticated', s[1],
      'select count(*) from public.notifications', 1);
    r := r || pg_temp.run_check('RLS: o''qituvchi o''quvchilarning eslatmalarini ko''rmaydi (faqat o''zi — 1 ta)', 'authenticated', tg,
      'select count(*) from public.notifications', 1);
    r := r || pg_temp.run_check('RLS: o''quvchi bildirishnoma yarata olmaydi', 'authenticated', s[1],
      format($q$insert into public.notifications (organization_id, user_id, type, title, body)
               values (%L, %L, 'exam_completed', 'Soxta', 'Soxta')$q$, org, s[1]), -1);
    x := pg_temp.as_user(s[1], format('select to_jsonb(public.mark_notifications_read(array[%L]::uuid[]))',
      (select n.id from public.notifications n where n.user_id = s[2] limit 1)));
    r := r || jsonb_build_object('test', 'o''qildi: boshqaning bildirishnomasini belgilay olmaydi (0)',
      'ok', x::text = '0' and (select read_at from public.notifications n where n.user_id = s[2] limit 1) is null,
      'detail', x::text);
    x := pg_temp.as_user(s[1], 'select to_jsonb(public.mark_notifications_read(null))');
    y := pg_temp.as_user(s[1], 'select to_jsonb(public.mark_notifications_read(null))');
    r := r || jsonb_build_object('test', 'o''qildi: o''zinikini belgilaydi (1), qayta — 0 (idempotent)',
      'ok', x::text = '1' and y::text = '0', 'detail', format('%s / %s', x, y));

    raise exception using errcode = 'P0001', message = 'ROLLBACK_FIXTURES';
  exception
    when raise_exception then
      if sqlerrm <> 'ROLLBACK_FIXTURES' then raise; end if;
  end;

  insert into res_results (n, test, ok, detail)
  select ord, x2 ->> 'test', (x2 ->> 'ok')::boolean, x2 ->> 'detail'
  from unnest(r) with ordinality as t(x2, ord);
end
$test$;

select '== JAMI ==' as test,
       format('%s / %s o''tdi', count(*) filter (where ok), count(*)) as natija,
       case when bool_and(ok) then '✅ HAMMASI YASHIL' else '❌ XATO BOR' end as izoh,
       0 as tartib, 0 as n
from res_results
union all
select format('%s. %s', n, test),
       case when ok then '✅ PASS' else '❌ FAIL' end,
       detail,
       case when ok then 2 else 1 end,
       n
from res_results
order by tartib, n;
