-- =====================================================================
-- EduTest Pro — o'qituvchi audit jurnali testlari (10-bosqich, 3-band)
--
-- Ishga tushirish: Supabase Dashboard → SQL Editor → shu faylni to'liq qo'yib → Run
--   (yoki: psql "$DATABASE_URL" -f supabase/tests/audit_test.sql)
--
-- Ikki o'qituvchi, ega, o'quvchilar va oldindan tayyorlangan audit yozuvlari: har kim aynan
-- qaysi yozuvlarni ko'rishi, filtrlar, sahifalash va IP maxfiyligi tekshiriladi. Oxirida ROLLBACK.
-- =====================================================================

drop table if exists pg_temp.aud_results;
create temp table aud_results (n integer, test text, ok boolean, detail text);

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


create or replace function pg_temp.audit_as(p_uid uuid, p_params jsonb) returns jsonb
language sql as $$
  select pg_temp.as_user(p_uid, format('select public.teacher_audit_log(%L::jsonb)', p_params));
$$;

do $test$
declare
  r     jsonb[] := '{}';
  x     jsonb;
  org   uuid := gen_random_uuid();
  org2  uuid := gen_random_uuid();
  own   uuid := gen_random_uuid();
  t1    uuid := gen_random_uuid();
  t2    uuid := gen_random_uuid();
  s1    uuid := gen_random_uuid();
  s2    uuid := gen_random_uuid();
  cl    uuid := gen_random_uuid();
  b1    uuid := gen_random_uuid();
  b2    uuid := gen_random_uuid();
  e1    uuid := gen_random_uuid();
  e2    uuid := gen_random_uuid();
  a1    uuid;
  a2    uuid;
  q     uuid;
  i     integer;
begin
  begin
    ------------------------------------------------------------------
    -- FIXTURE
    ------------------------------------------------------------------
    insert into public.organizations (id, name, slug) values
      (org, 'Audit test', 'aud-' || substr(org::text, 1, 8)),
      (org2, 'Boshqa maktab', 'aud2-' || substr(org2::text, 1, 8));
    insert into auth.users (id, aud, role, email, created_at, updated_at)
    select u, 'authenticated', 'authenticated', u::text || '@aud.test', now(), now()
      from unnest(array[own, t1, t2, s1, s2]) u;
    insert into public.profiles (id, organization_id, login, full_name) values
      (own, org, 'aud.owner', 'Audit Egasi'),
      (t1, org, 'aud.t1', 'Birinchi O''qituvchi'),
      (t2, org, 'aud.t2', 'Ikkinchi O''qituvchi'),
      (s1, org, 'aud.s1', 'Talaba Bir'),
      (s2, org, 'aud.s2', 'Talaba Ikki');
    insert into public.organization_members (organization_id, user_id, role) values
      (org, own, 'owner'), (org, t1, 'teacher'), (org, t2, 'teacher'), (org, s1, 'student'), (org, s2, 'student');
    insert into public.classes (id, organization_id, name, academic_year, teacher_id)
      values (cl, org, '9-A', '2026-2027', t1);
    insert into public.class_students (class_id, student_id) values (cl, s1);
    insert into public.question_banks (id, organization_id, owner_id, title) values
      (b1, org, t1, 'T1 banki'), (b2, org, t2, 'T2 banki');
    for i in 1..2 loop
      q := gen_random_uuid();
      insert into public.questions (id, bank_id, text, points)
        values (q, case when i = 1 then b1 else b2 end, 'Audit savoli ' || i, 1);
      insert into public.question_options (question_id, position, text)
      select q, p, chr(64 + p) || '-javob' from generate_series(1, 4) p;
      insert into public.question_answer_keys (question_id, correct_option_id)
      select q, o.id from public.question_options o where o.question_id = q and o.position = 1;
    end loop;
    insert into public.exams (id, organization_id, bank_id, created_by, title, status, duration_minutes,
                              start_at, end_at, question_count, question_points, max_attempts, pass_percent,
                              result_visibility, answers_visibility) values
      (e1, org, b1, t1, 'T1 imtihoni', 'active', 30, now() - interval '1 hour', now() + interval '1 day', 1, 1, 1, 60, 'full', 'never'),
      (e2, org, b2, t2, 'T2 imtihoni', 'active', 30, now() - interval '1 hour', now() + interval '1 day', 1, 1, 1, 60, 'full', 'never');
    insert into public.exam_assignments (exam_id, student_id) values (e1, s1), (e2, s2);
    a1 := (pg_temp.as_user(s1, format('select public.start_exam_attempt(%L)', e1)) ->> 'attemptId')::uuid;
    a2 := (pg_temp.as_user(s2, format('select public.start_exam_attempt(%L)', e2)) ->> 'attemptId')::uuid;

    -- Audit yozuvlari (vaqt: 1-yozuv 2026-12-20, qolganlari hozir, tartib bilan)
    insert into public.audit_logs (organization_id, actor_id, actor_role, action, status, entity_type, entity_id, ip, metadata, created_at) values
      (org,  t1,  'teacher', 'auth.login',                     'success', 'session',       null,      '10.0.0.1', '{}', '2026-12-20 10:00+05'),
      (org,  t2,  'teacher', 'auth.login',                     'success', 'session',       null,      '10.0.0.2', '{}', now() - interval '9 minutes'),
      (org,  s1,  'student', 'attempt.start',                  'success', 'exam_attempt',  a1::text,  '10.0.0.3', '{}', now() - interval '8 minutes'),
      (org,  s2,  'student', 'attempt.start',                  'success', 'exam_attempt',  a2::text,  '10.0.0.4', '{}', now() - interval '7 minutes'),
      (org,  own, 'owner',   'users.reset_student_password',   'success', 'profile',       s1::text,  '10.0.0.5', '{}', now() - interval '6 minutes'),
      (org,  own, 'owner',   'exam.status',                    'success', 'exam',          e1::text,  '10.0.0.6', '{}', now() - interval '5 minutes'),
      (org,  t2,  'teacher', 'bank.update',                    'denied',  'question_bank', b1::text,  '10.0.0.7', '{}', now() - interval '4 minutes'),
      (org,  s1,  'student', 'auth.login',                     'denied',  'session',       null,      '10.0.0.8', '{}', now() - interval '3 minutes'),
      (org2, t1,  'teacher', 'auth.login',                     'success', 'session',       null,      '10.0.0.9', '{}', now() - interval '2 minutes'),
      (org,  t1,  'teacher', 'results.export',                 'error',   'exam',          'yaroqsiz-id', '10.0.0.10', '{"format":"csv"}', now() - interval '1 minute'),
      (org,  s2,  'student', 'attempt.submit',                 'success', 'exam_attempt',  'yaroqsiz', '10.0.0.11', '{}', now() - interval '30 seconds');

    ------------------------------------------------------------------
    -- Kim nimani ko'radi
    ------------------------------------------------------------------
    x := pg_temp.audit_as(t1, '{}');
    r := r || jsonb_build_object('test', 't1: o''zi + o''z imtihoni urinishi + o''z o''quvchisi profili + o''z imtihoni + o''z banki = 6',
      'ok', (x ->> 'total')::int = 6, 'detail', x ->> 'total');
    r := r || jsonb_build_object('test', 't1: aniq to''plam (login, attempt.start a1, reset s1, exam.status e1, bank.update b1, results.export)',
      'ok', (select array_agg(e ->> 'action' order by e ->> 'action') from jsonb_array_elements(x -> 'rows') e)
            = array['attempt.start', 'auth.login', 'bank.update', 'exam.status', 'results.export', 'users.reset_student_password'],
      'detail', (select string_agg(e ->> 'action', ', ') from jsonb_array_elements(x -> 'rows') e));
    r := r || jsonb_build_object('test', 't1: begona o''quvchi urinishi (a2) va boshqa tashkilot yozuvi ko''rinmaydi',
      'ok', not exists (select 1 from jsonb_array_elements(x -> 'rows') e
                         where e ->> 'entityId' = a2::text or e ->> 'ip' = '10.0.0.9' or e ->> 'actorId' = s2::text),
      'detail', 'ok');
    r := r || jsonb_build_object('test', 't1: IP manzil o''qituvchiga qaytmaydi (hammasi null), isAdmin=false',
      'ok', not exists (select 1 from jsonb_array_elements(x -> 'rows') e where e ->> 'ip' is not null)
            and (x ->> 'isAdmin')::boolean = false,
      'detail', x ->> 'isAdmin');
    r := r || jsonb_build_object('test', 't1: eng yangi birinchi (results.export), isMe = true',
      'ok', x -> 'rows' -> 0 ->> 'action' = 'results.export' and (x -> 'rows' -> 0 ->> 'isMe')::boolean,
      'detail', x -> 'rows' -> 0 ->> 'action');
    r := r || jsonb_build_object('test', 't1: bajaruvchi ismi va logini qaytadi',
      'ok', exists (select 1 from jsonb_array_elements(x -> 'rows') e
                     where e ->> 'action' = 'attempt.start' and e ->> 'actorName' = 'Talaba Bir' and e ->> 'actorLogin' = 'aud.s1'),
      'detail', 'ok');

    x := pg_temp.audit_as(t2, '{}');
    r := r || jsonb_build_object('test', 't2: o''z login + o''z bank.update + o''z imtihoni urinishi (a2) = 3',
      'ok', (x ->> 'total')::int = 3, 'detail', (select string_agg(e ->> 'action', ', ') from jsonb_array_elements(x -> 'rows') e));

    x := pg_temp.audit_as(own, '{}');
    r := r || jsonb_build_object('test', 'ega: tashkilotning barcha yozuvlari (10), boshqa tashkilotniki yo''q',
      'ok', (x ->> 'total')::int = 10 and (x ->> 'isAdmin')::boolean, 'detail', x ->> 'total');
    r := r || jsonb_build_object('test', 'ega: IP manzil ko''rinadi',
      'ok', not exists (select 1 from jsonb_array_elements(x -> 'rows') e where e ->> 'ip' is null), 'detail', 'ok');

    r := r || pg_temp.expect_error('o''quvchi: audit jurnali taqiqlangan', 'authenticated', s1,
      'select public.teacher_audit_log(''{}''::jsonb)', 'forbidden');
    r := r || pg_temp.run_check('anon: funksiyani chaqira olmaydi', 'anon', null,
      'select count(*) from public.teacher_audit_log(''{}''::jsonb)', -1);
    r := r || pg_temp.run_check('o''qituvchi: audit_logs jadvalini to''g''ridan-to''g''ri o''qiy olmaydi (RLS, 0 qator)', 'authenticated', t1,
      'select count(*) from public.audit_logs', 0);

    ------------------------------------------------------------------
    -- Filtrlar va sahifalash (t1)
    ------------------------------------------------------------------
    x := pg_temp.audit_as(t1, '{"status":"error"}');
    r := r || jsonb_build_object('test', 'filtr: status=error → 1 (results.export)',
      'ok', (x ->> 'total')::int = 1 and x -> 'rows' -> 0 ->> 'action' = 'results.export', 'detail', x ->> 'total');
    x := pg_temp.audit_as(t1, '{"status":"denied"}');
    r := r || jsonb_build_object('test', 'filtr: status=denied → 1 (bank.update)',
      'ok', (x ->> 'total')::int = 1, 'detail', x ->> 'total');
    x := pg_temp.audit_as(t1, '{"category":"attempt"}');
    r := r || jsonb_build_object('test', 'filtr: category=attempt → 1',
      'ok', (x ->> 'total')::int = 1 and x -> 'rows' -> 0 ->> 'category' = 'attempt', 'detail', x ->> 'total');
    x := pg_temp.audit_as(t1, '{"category":"questions"}');
    r := r || jsonb_build_object('test', 'filtr: category=questions → 1 (bank.update)',
      'ok', (x ->> 'total')::int = 1, 'detail', x ->> 'total');
    x := pg_temp.audit_as(t1, '{"category":"roster"}');
    r := r || jsonb_build_object('test', 'filtr: category=roster → 1 (users.reset_student_password)',
      'ok', (x ->> 'total')::int = 1, 'detail', x ->> 'total');
    x := pg_temp.audit_as(t1, '{"q":"egasi"}');
    r := r || jsonb_build_object('test', 'filtr: q=egasi (katta-kichik harfsiz) → 2 (ega amallari)',
      'ok', (x ->> 'total')::int = 2, 'detail', x ->> 'total');
    x := pg_temp.audit_as(t1, '{"q":"aud.s1"}');
    r := r || jsonb_build_object('test', 'filtr: q=login → 1',
      'ok', (x ->> 'total')::int = 1, 'detail', x ->> 'total');
    x := pg_temp.audit_as(t1, '{"from":"2026-12-21"}');
    r := r || jsonb_build_object('test', 'filtr: from=2026-12-21 → 20-dekabrdagi yozuv tushib qoladi (5)',
      'ok', (x ->> 'total')::int = 5, 'detail', x ->> 'total');
    x := pg_temp.audit_as(t1, '{"from":"2026-12-20","to":"2026-12-20"}');
    r := r || jsonb_build_object('test', 'filtr: from=to=2026-12-20 (Toshkent kuni) → 1',
      'ok', (x ->> 'total')::int = 1 and x -> 'rows' -> 0 ->> 'action' = 'auth.login', 'detail', x ->> 'total');
    x := pg_temp.audit_as(t1, '{"pageSize":4,"page":2}');
    r := r || jsonb_build_object('test', 'sahifalash: pageSize=4, page=2 → 2 qator, total=6',
      'ok', jsonb_array_length(x -> 'rows') = 2 and (x ->> 'total')::int = 6, 'detail', jsonb_array_length(x -> 'rows'));
    x := pg_temp.audit_as(t1, '{"pageSize":4,"page":3}');
    r := r || jsonb_build_object('test', 'sahifalash: bo''sh sahifa → 0 qator, total saqlanadi',
      'ok', jsonb_array_length(x -> 'rows') = 0 and (x ->> 'total')::int = 6, 'detail', x ->> 'total');
    x := pg_temp.audit_as(t1, '{"status":"zzz","category":"yo''q","from":"2026-02-31","page":"-1","pageSize":"99999"}');
    r := r || jsonb_build_object('test', 'noto''g''ri qiymatlar e''tiborsiz → standart (6 ta, pageSize ≤ 200)',
      'ok', (x ->> 'total')::int = 6 and (x ->> 'pageSize')::int <= 200, 'detail', format('%s / %s', x ->> 'total', x ->> 'pageSize'));
    r := r || pg_temp.expect_error('jsonb massiv parametri rad etiladi', 'authenticated', t1,
      'select public.teacher_audit_log(''[]''::jsonb)', 'invalid_input');

    raise exception using errcode = 'P0001', message = 'ROLLBACK_FIXTURES';
  exception
    when raise_exception then
      if sqlerrm <> 'ROLLBACK_FIXTURES' then raise; end if;
  end;

  insert into aud_results (n, test, ok, detail)
  select ord, x2 ->> 'test', (x2 ->> 'ok')::boolean, x2 ->> 'detail'
  from unnest(r) with ordinality as t(x2, ord);
end
$test$;

select '== JAMI ==' as test,
       format('%s / %s o''tdi', count(*) filter (where ok), count(*)) as natija,
       case when bool_and(ok) then '✅ HAMMASI YASHIL' else '❌ XATO BOR' end as izoh,
       0 as tartib, 0 as n
from aud_results
union all
select format('%s. %s', n, test),
       case when ok then '✅ PASS' else '❌ FAIL' end,
       detail,
       case when ok then 2 else 1 end,
       n
from aud_results
order by tartib, n;
