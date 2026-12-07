-- =====================================================================
-- EduTest Pro — imtihon generatori va imtihon amallari testlari (6-bosqich)
--
-- Ishga tushirish:
--   * Supabase Dashboard → SQL Editor → shu faylni to'liq qo'yib → Run
--   * yoki: psql "$DATABASE_URL" -f supabase/tests/generator_test.sql
--
-- Ssenariy: 100 savollik bank, imtihonda 25 ta savol, 30 o'quvchi (spetsifikatsiya bo'yicha).
-- Har bir chaqiriq haqiqiy rol nomidan (authenticated + JWT sub). Oxirida hammasi ROLLBACK.
-- Poyga holati (parallel 2 so'rov) alohida tekshiriladi: bitta SQL sessiyada parallel bo'lmaydi
-- (lokal: generator_race.sh, haqiqiy Supabase: e2e/exams.spec.ts).
-- =====================================================================

drop table if exists pg_temp.gen_results;
create temp table gen_results (n integer, test text, ok boolean, detail text);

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

do $test$
declare
  r      jsonb[] := '{}';
  x      jsonb;
  org    uuid := gen_random_uuid();
  tg     uuid := gen_random_uuid();  -- imtihon egasi
  t2     uuid := gen_random_uuid();  -- boshqa o'qituvchi
  sx     uuid := gen_random_uuid();  -- tayinlanmagan o'quvchi
  sg     uuid[] := '{}';
  cg     uuid := gen_random_uuid();
  bg     uuid := gen_random_uuid();  -- 100 savol
  bs     uuid := gen_random_uuid();  -- 20 savol
  bt     uuid := gen_random_uuid();  -- 2 ta To'g'ri/Noto'g'ri
  eg     uuid := gen_random_uuid();  -- asosiy: 25 ta / 30 o'quvchi / 2 urinish
  es     uuid := gen_random_uuid();  -- ertaga boshlanadi
  ea     uuid := gen_random_uuid();  -- vaqti kelgan, lekin saqlangan holati 'scheduled'
  ec     uuid := gen_random_uuid();  -- muddati o'tgan, saqlangan holati 'active'
  en     uuid := gen_random_uuid();  -- bankda savol yetmaydi
  et     uuid := gen_random_uuid();  -- To'g'ri/Noto'g'ri
  i      integer;
  j      integer;
  u      uuid;
  q      uuid;
  v_ok   integer;
  v_fail text;
  v_min  integer;
  v_max  integer;
  v_sum  integer;
  v_cnt  integer;
  v_att1 uuid;
  v_att2 uuid;
  v_h1   text;
  v_h2   text;
  v_chi  numeric;
  v_new  uuid;
begin
  begin  -- ichki blok: oxirida ataylab xato bilan ROLLBACK qilinadi
    ------------------------------------------------------------------
    -- FIXTURE'lar
    ------------------------------------------------------------------
    insert into public.organizations (id, name, slug) values (org, 'Gen test', 'gen-test-' || substr(org::text, 1, 8));
    for i in 1..30 loop
      sg := sg || gen_random_uuid();
    end loop;
    foreach u in array sg || array[tg, t2, sx] loop
      insert into auth.users (id, aud, role, email, created_at, updated_at)
      values (u, 'authenticated', 'authenticated', u::text || '@gen.test', now(), now());
    end loop;
    insert into public.profiles (id, organization_id, login, full_name)
    select u2, org, 'gen.s' || ord, 'Gen O''quvchi ' || ord from unnest(sg) with ordinality as t(u2, ord);
    insert into public.profiles (id, organization_id, login, full_name) values
      (tg, org, 'gen.teacher', 'Gen Teacher'), (t2, org, 'gen.teacher2', 'Gen Teacher 2'),
      (sx, org, 'gen.outside', 'Tayinlanmagan');
    insert into public.organization_members (organization_id, user_id, role)
    select org, u2, 'student' from unnest(sg) u2;
    insert into public.organization_members (organization_id, user_id, role) values
      (org, tg, 'teacher'), (org, t2, 'teacher'), (org, sx, 'student');
    insert into public.classes (id, organization_id, name, academic_year, teacher_id)
      values (cg, org, '10-A', '2026-2027', tg);
    insert into public.class_students (class_id, student_id) select cg, u2 from unnest(sg) u2;

    insert into public.question_banks (id, organization_id, owner_id, title) values
      (bg, org, tg, 'Gen bank 100'), (bs, org, tg, 'Gen bank 20'), (bt, org, tg, 'Gen bank TF');
    for i in 1..100 loop
      q := gen_random_uuid();
      insert into public.questions (id, bank_id, text, points) values (q, bg, 'Gen savol ' || i, 1);
      insert into public.question_options (question_id, position, text)
      select q, p, chr(64 + p) || '-javob ' || i from generate_series(1, 4) p;
      insert into public.question_answer_keys (question_id, correct_option_id)
      select q, o.id from public.question_options o where o.question_id = q and o.position = 2;
      if i <= 20 then
        insert into public.questions (id, bank_id, text, points) values (gen_random_uuid(), bs, 'Kichik ' || i, 1);
      end if;
    end loop;
    insert into public.question_options (question_id, position, text)
    select q2.id, p, chr(64 + p) || '-kichik' from public.questions q2, generate_series(1, 4) p where q2.bank_id = bs;
    insert into public.question_answer_keys (question_id, correct_option_id)
    select o.question_id, o.id from public.question_options o
      join public.questions q2 on q2.id = o.question_id where q2.bank_id = bs and o.position = 1;
    for i in 1..2 loop
      q := gen_random_uuid();
      insert into public.questions (id, bank_id, text, type, points) values (q, bt, 'TF ' || i, 'true_false', 1);
      insert into public.question_options (question_id, position, text) values (q, 1, 'To''g''ri'), (q, 2, 'Noto''g''ri');
      insert into public.question_answer_keys (question_id, correct_option_id)
      select q, o.id from public.question_options o where o.question_id = q and o.position = 1;
    end loop;

    insert into public.exams (id, organization_id, bank_id, created_by, title, status, duration_minutes,
                              start_at, end_at, question_count, question_points, max_attempts,
                              shuffle_questions, shuffle_options) values
      (eg, org, bg, tg, 'Gen: 25/100', 'active', 30, now() - interval '1 hour', now() + interval '1 day', 25, 2, 2, true, true),
      (es, org, bg, tg, 'Gen: ertaga', 'scheduled', 30, now() + interval '1 day', now() + interval '2 days', 5, 1, 1, true, true),
      (ea, org, bg, tg, 'Gen: vaqti keldi', 'scheduled', 30, now() - interval '1 minute', now() + interval '1 hour', 5, 1, 1, true, true),
      (ec, org, bg, tg, 'Gen: muddati o''tdi', 'active', 30, now() - interval '2 days', now() - interval '1 day', 5, 1, 1, true, true),
      (en, org, bs, tg, 'Gen: savol yetmaydi', 'active', 30, now() - interval '1 hour', now() + interval '1 day', 25, 1, 1, true, true),
      (et, org, bt, tg, 'Gen: TF', 'active', 30, now() - interval '1 hour', now() + interval '1 day', 2, 1, 1, true, true);
    insert into public.exam_assignments (exam_id, class_id)
    select e2, cg from unnest(array[eg, es, ea, ec, en, et]) e2;

    ------------------------------------------------------------------
    -- 1. Generator: 100 savol / 25 ta / 30 o'quvchi
    ------------------------------------------------------------------
    v_ok := 0; v_fail := '';
    foreach u in array sg loop
      x := pg_temp.run_check('gen', 'authenticated', u,
        format($q$select (public.start_exam_attempt(%L) ->> 'created')::boolean::int$q$, eg), 1);
      if (x ->> 'ok')::boolean then v_ok := v_ok + 1; else v_fail := x ->> 'detail'; end if;
    end loop;
    r := r || jsonb_build_object('test', 'generator: 30 o''quvchiga variant yaratildi', 'ok', v_ok = 30,
      'detail', format('%s / 30 %s', v_ok, v_fail));

    select count(*) into v_cnt from public.exam_attempts where exam_id = eg;
    r := r || jsonb_build_object('test', 'generator: urinishlar soni 30', 'ok', v_cnt = 30, 'detail', format('%s ta', v_cnt));

    select count(*) into v_cnt from (
      select t.id from public.exam_attempts t join public.attempt_questions aq on aq.attempt_id = t.id
       where t.exam_id = eg group by t.id having count(*) <> 25) z;
    r := r || jsonb_build_object('test', 'generator: har urinishda aynan 25 ta savol', 'ok', v_cnt = 0,
      'detail', format('25 tadan farqli urinish: %s', v_cnt));

    select count(*) into v_cnt from (
      select t.id from public.exam_attempts t join public.attempt_questions aq on aq.attempt_id = t.id
       where t.exam_id = eg group by t.id having count(*) <> count(distinct aq.question_id)) z;
    r := r || jsonb_build_object('test', 'takrorlanish: bir urinishda bir savol ikki marta yo''q', 'ok', v_cnt = 0,
      'detail', format('takrorli urinish: %s', v_cnt));

    select count(*) into v_cnt from public.attempt_questions aq
      join public.exam_attempts t on t.id = aq.attempt_id
      join public.questions q2 on q2.id = aq.question_id
     where t.exam_id = eg and q2.bank_id <> bg;
    r := r || jsonb_build_object('test', 'generator: savollar faqat imtihon bankidan', 'ok', v_cnt = 0,
      'detail', format('begona bank savoli: %s', v_cnt));

    select min(c), max(c), sum(c), count(*) into v_min, v_max, v_sum, v_cnt
    from (select aq.question_id, count(*) c from public.attempt_questions aq
            join public.exam_attempts t on t.id = aq.attempt_id
           where t.exam_id = eg group by aq.question_id) z;
    r := r || jsonb_build_object('test', 'taqsimot: 30 × 25 = 750 ta tanlov, 100 savolning hammasi ishlatilgan',
      'ok', v_sum = 750 and v_cnt = 100, 'detail', format('jami %s, ishlatilgan savol %s', v_sum, v_cnt));
    r := r || jsonb_build_object('test', 'taqsimot tekisligi: max − min ≤ 1 (o''rtacha 7,5)',
      'ok', v_max - v_min <= 1, 'detail', format('min %s, max %s, farq %s', v_min, v_max, v_max - v_min));

    select count(*) into v_cnt
    from public.exam_question_usage u
    full join (select aq.question_id, count(*) c from public.attempt_questions aq
                 join public.exam_attempts t on t.id = aq.attempt_id
                where t.exam_id = eg group by aq.question_id) z
      on z.question_id = u.question_id and u.exam_id = eg
    where (u.exam_id = eg or u.exam_id is null) and coalesce(u.used_count, -1) <> coalesce(z.c, -2);
    r := r || jsonb_build_object('test', 'hisoblagich haqiqiy taqsimotga teng', 'ok', v_cnt = 0,
      'detail', format('nomuvofiq: %s', v_cnt));

    -- Determinizm: qayta so'rov o'sha urinish va o'sha variantni qaytaradi
    select t.id into v_att1 from public.exam_attempts t where t.exam_id = eg and t.student_id = sg[1];
    select md5(string_agg(aq.question_id::text || aq.position || aq.snapshot::text, '|' order by aq.position))
      into v_h1 from public.attempt_questions aq where aq.attempt_id = v_att1;
    r := r || pg_temp.run_check('determinizm: qayta so''rov yangi variant yaratmaydi (created=false)', 'authenticated', sg[1],
      format($q$select (public.start_exam_attempt(%L) ->> 'created')::boolean::int$q$, eg), 0);
    r := r || pg_temp.run_check('determinizm: qayta so''rov o''sha urinish id''sini qaytaradi', 'authenticated', sg[1],
      format($q$select ((public.start_exam_attempt(%L) ->> 'attemptId')::uuid = %L)::int$q$, eg, v_att1), 1);
    select md5(string_agg(aq.question_id::text || aq.position || aq.snapshot::text, '|' order by aq.position))
      into v_h2 from public.attempt_questions aq where aq.attempt_id = v_att1;
    r := r || jsonb_build_object('test', 'determinizm: savollar, tartib va variantlar bir xil (md5)', 'ok', v_h1 = v_h2,
      'detail', format('%s = %s', left(v_h1, 10), left(v_h2, 10)));
    select count(*) into v_cnt from public.exam_attempts where exam_id = eg;
    r := r || jsonb_build_object('test', 'determinizm: urinishlar soni o''zgarmadi (30)', 'ok', v_cnt = 30,
      'detail', format('%s ta', v_cnt));

    ------------------------------------------------------------------
    -- 2. Variantlar (javob variantlari) va snapshot
    ------------------------------------------------------------------
    select count(*) into v_cnt
    from public.attempt_questions aq join public.exam_attempts t on t.id = aq.attempt_id
    where t.exam_id = eg and (
      select array_agg((o ->> 'id')::uuid order by (o ->> 'id')) from jsonb_array_elements(aq.snapshot -> 'options') o
    ) is distinct from (
      select array_agg(qo.id order by qo.id) from public.question_options qo where qo.question_id = aq.question_id);
    r := r || jsonb_build_object('test', 'variantlar: asl option id''lar to''liq saqlangan', 'ok', v_cnt = 0,
      'detail', format('nomuvofiq savol: %s', v_cnt));

    select count(*) into v_cnt
    from public.attempt_questions aq join public.exam_attempts t on t.id = aq.attempt_id,
         jsonb_array_elements(aq.snapshot -> 'options') with ordinality o(v, ord)
    where t.exam_id = eg
      and ((o.v ->> 'position')::int <> o.ord or o.v ->> 'label' <> chr(64 + o.ord::int));
    r := r || jsonb_build_object('test', 'variantlar: A/B/C/D faqat ko''rsatish yorlig''i (ketma-ket)', 'ok', v_cnt = 0,
      'detail', format('noto''g''ri yorliq: %s', v_cnt));

    select count(*) into v_cnt
    from public.attempt_questions aq join public.exam_attempts t on t.id = aq.attempt_id
    where t.exam_id = eg and (
      select array_agg((o ->> 'id')::uuid order by ord) from jsonb_array_elements(aq.snapshot -> 'options') with ordinality x(o, ord)
    ) is distinct from (
      select array_agg(qo.id order by qo.position) from public.question_options qo where qo.question_id = aq.question_id);
    r := r || jsonb_build_object('test', 'variantlar aralashtirilgan (kutilgan ≈ 95,8% = 23/24)', 'ok', v_cnt > 650,
      'detail', format('750 tadan %s tasida tartib o''zgargan (%s%%)', v_cnt, round(v_cnt * 100.0 / 750, 1)));

    select count(*) into v_cnt from (
      select t.id from public.exam_attempts t join public.attempt_questions aq on aq.attempt_id = t.id
        join public.questions q2 on q2.id = aq.question_id
       where t.exam_id = eg group by t.id
      having array_agg(q2.id order by aq.position) <> array_agg(q2.id order by q2.created_at, q2.id)) z;
    r := r || jsonb_build_object('test', 'savollar tartibi aralashtirilgan (30 urinishning hammasida)', 'ok', v_cnt = 30,
      'detail', format('%s / 30', v_cnt));

    select count(*) into v_cnt from public.attempt_questions aq join public.exam_attempts t on t.id = aq.attempt_id
     where t.exam_id = eg and (aq.snapshot::text ilike '%correct%' or aq.snapshot::text ilike '%answer%'
                              or aq.points <> 2 or (aq.snapshot ->> 'points')::numeric <> 2);
    r := r || jsonb_build_object('test', 'snapshotda to''g''ri javob yo''q; ball = savol bali (2)', 'ok', v_cnt = 0,
      'detail', format('muammoli: %s', v_cnt));
    select count(*) into v_cnt from public.exam_attempts where exam_id = eg and max_score <> 50;
    r := r || jsonb_build_object('test', 'urinish max_score = umumiy ball (25 × 2 = 50)', 'ok', v_cnt = 0,
      'detail', format('farqli: %s', v_cnt));

    r := r || pg_temp.run_check('To''g''ri/Noto''g''ri: urinish yaratiladi', 'authenticated', sg[1],
      format($q$select (public.start_exam_attempt(%L) ->> 'created')::boolean::int$q$, et), 1);
    r := r || pg_temp.run_check('To''g''ri/Noto''g''ri: variantlar tartibi o''zgarmaydi (To''g''ri, Noto''g''ri)', null, null,
      format($q$select count(*) from public.attempt_questions aq join public.exam_attempts t on t.id = aq.attempt_id
        where t.exam_id = %L and aq.snapshot -> 'options' -> 0 ->> 'text' = 'To''g''ri'
          and aq.snapshot -> 'options' -> 1 ->> 'text' = 'Noto''g''ri'$q$, et), 2);

    ------------------------------------------------------------------
    -- 3. Xavfsizlik (RLS va o'zgarmaslik)
    ------------------------------------------------------------------
    r := r || pg_temp.run_check('o''quvchi faqat o''z variantini ko''radi (25 ta)', 'authenticated', sg[2],
      format($q$select count(*) from public.attempt_questions aq join public.exam_attempts t on t.id = aq.attempt_id
               where t.exam_id = %L$q$, eg), 25);
    r := r || pg_temp.run_check('o''quvchi to''g''ri javob kalitlarini ko''rmaydi', 'authenticated', sg[2],
      'select count(*) from public.question_answer_keys', 0);
    r := r || pg_temp.run_check('o''quvchi taqsimot hisoblagichini ko''rmaydi', 'authenticated', sg[2],
      'select count(*) from public.exam_question_usage', 0);
    r := r || pg_temp.run_check('o''quvchi hisoblagichga yoza olmaydi', 'authenticated', sg[2],
      format('insert into public.exam_question_usage (exam_id, question_id, used_count) select %L, id, 0 from public.questions limit 1', eg), -1);
    r := r || pg_temp.run_check('o''qituvchi taqsimotni ko''radi (100 savol)', 'authenticated', tg,
      format('select count(*) from public.exam_question_usage where exam_id = %L', eg), 100);
    r := r || pg_temp.run_check('boshqa o''qituvchi taqsimotni ko''rmaydi', 'authenticated', t2,
      format('select count(*) from public.exam_question_usage where exam_id = %L', eg), 0);
    r := r || pg_temp.run_check('variant o''zgarmaydi: snapshot''ni yangilab bo''lmaydi (hatto server)', null, null,
      format($q$update public.attempt_questions set snapshot = '{"text":"x","options":[]}'::jsonb where attempt_id = %L$q$, v_att1), -1);
    r := r || pg_temp.run_check('o''quvchi o''z variantini yangilay olmaydi', 'authenticated', sg[1],
      format('update public.attempt_questions set position = position where attempt_id = %L', v_att1), -1);

    ------------------------------------------------------------------
    -- 4. Ikkinchi urinish va cheklovlar
    ------------------------------------------------------------------
    update public.exam_attempts set status = 'submitted', submitted_at = now() where id = v_att1;
    r := r || pg_temp.run_check('ikkinchi urinish: yangi variant (attemptNo = 2)', 'authenticated', sg[1],
      format($q$select (public.start_exam_attempt(%L) ->> 'attemptNo')::int$q$, eg), 2);
    select t.id into v_att2 from public.exam_attempts t where t.exam_id = eg and t.student_id = sg[1] and t.attempt_no = 2;
    select count(*) into v_cnt from public.attempt_questions a2
      where a2.attempt_id = v_att2
        and a2.question_id in (select a1.question_id from public.attempt_questions a1 where a1.attempt_id = v_att1);
    r := r || jsonb_build_object('test', 'ikkinchi urinish: oldin tushgan savollar takrorlanmadi (75 ta yangi bor)',
      'ok', v_cnt = 0, 'detail', format('takrorlangan: %s / 25', v_cnt));
    update public.exam_attempts set status = 'submitted', submitted_at = now() where id = v_att2;
    r := r || pg_temp.expect_error('urinishlar tugagach yangi urinish rad etiladi', 'authenticated', sg[1],
      format('select public.start_exam_attempt(%L)', eg), 'attempts_exhausted');
    r := r || pg_temp.expect_error('tayinlanmagan o''quvchi: imtihon "topilmadi"', 'authenticated', sx,
      format('select public.start_exam_attempt(%L)', eg), 'exam_not_found');
    r := r || pg_temp.expect_error('o''qituvchi o''quvchi urinishini yarata olmaydi', 'authenticated', tg,
      format('select public.start_exam_attempt(%L)', eg), 'exam_not_found');
    r := r || pg_temp.expect_error('anon chaqira olmaydi', 'anon', null,
      format('select public.start_exam_attempt(%L)', eg), '');
    r := r || pg_temp.expect_error('boshlanmagan (ertaga) imtihon — urinish yo''q', 'authenticated', sg[3],
      format('select public.start_exam_attempt(%L)', es), 'exam_not_active');
    r := r || pg_temp.expect_error('bankda savol yetmasa generator rad etadi', 'authenticated', sg[3],
      format('select public.start_exam_attempt(%L)', en), 'not_enough_questions');

    ------------------------------------------------------------------
    -- 5. Holat avtomatikasi (vaqt bo'yicha)
    ------------------------------------------------------------------
    r := r || pg_temp.run_check('holat: vaqti kelgan "scheduled" — so''rov paytida faol, urinish yaratiladi', 'authenticated', sg[4],
      format($q$select (public.start_exam_attempt(%L) ->> 'created')::boolean::int$q$, ea), 1);
    r := r || pg_temp.run_check('holat: saqlangan holat ham "active" bo''ldi', null, null,
      format($q$select count(*) from public.exams where id = %L and status = 'active'$q$, ea), 1);
    r := r || pg_temp.run_check('holat: get_exam muddati o''tganni "completed" ko''rsatadi', 'authenticated', tg,
      format($q$select (public.get_exam(%L) ->> 'status' = 'completed')::int$q$, ec), 1);
    r := r || pg_temp.expect_error('holat: muddati o''tgan imtihonda urinish yo''q', 'authenticated', sg[4],
      format('select public.start_exam_attempt(%L)', ec), 'exam_not_active');
    r := r || pg_temp.run_check('holat: sync_exam_statuses 1 ta imtihonni yangiladi', null, null,
      format('select public.sync_exam_statuses(%L)', ec), 1);
    r := r || pg_temp.run_check('holat: saqlangan holat endi "completed"', null, null,
      format($q$select count(*) from public.exams where id = %L and status = 'completed'$q$, ec), 1);

    ------------------------------------------------------------------
    -- 6. O'qituvchi amallari: yaratish tekshiruvi, qulf, nusxa, o'chirish
    ------------------------------------------------------------------
    r := r || pg_temp.expect_error('yaratish: bankda savol yetmasa bloklanadi ("Bankda 20 ta savol bor, 25 talab qilinmoqda")', 'authenticated', tg,
      format($q$select public.save_exam(jsonb_build_object('title', 'Yetmaydi', 'bankId', %L, 'questionCount', 25,
        'questionPoints', 1, 'durationMinutes', 30))$q$, bs), 'not_enough_questions');
    r := r || pg_temp.run_check('yaratish: qoralama yaratiladi (o''qituvchi nomidan)', 'authenticated', tg,
      format($q$select public.save_exam(jsonb_build_object(
        'title', 'Yangi imtihon', 'bankId', %L, 'questionCount', 10, 'questionPoints', 2, 'durationMinutes', 40,
        'classIds', jsonb_build_array(%L)))$q$, bg, cg), -2);
    select id into v_new from public.exams where title = 'Yangi imtihon' and organization_id = org;
    r := r || pg_temp.run_check('yaratish: sinf biriktirilgan', 'authenticated', tg,
      format('select count(*) from public.exam_assignments where exam_id = %L and class_id = %L', v_new, cg), 1);
    r := r || pg_temp.run_check('yaratish: umumiy ball = 10 × 2 = 20, holat qoralama', null, null,
      format($q$select count(*) from public.exams where id = %L and total_points = 20 and status = 'draft'$q$, v_new), 1);
    r := r || pg_temp.expect_error('e''lon qilish: vaqt kiritilmagan — rad', 'authenticated', tg,
      format($q$select public.set_exam_status(%L, 'publish')$q$, v_new), 'window_required');
    r := r || pg_temp.run_check('tahrirlash: vaqt kiritiladi', 'authenticated', tg,
      format($q$select public.save_exam(jsonb_build_object(
        'title', 'Yangi imtihon', 'bankId', %2$L, 'questionCount', 10, 'questionPoints', 2, 'durationMinutes', 40,
        'startAt', now() + interval '1 day', 'endAt', now() + interval '2 days', 'classIds', jsonb_build_array(%3$L)), %1$L)$q$,
        v_new, bg, cg), -2);
    r := r || pg_temp.run_check('e''lon qilish: vaqt kiritilgach — rejalashtirilgan', 'authenticated', tg,
      format($q$select (public.set_exam_status(%L, 'publish') = 'scheduled')::int$q$, v_new), 1);
    r := r || pg_temp.run_check('qoralamaga qaytarish (boshlanmagan)', 'authenticated', tg,
      format($q$select (public.set_exam_status(%L, 'unpublish') = 'draft')::int$q$, v_new), 1);
    r := r || pg_temp.run_check('nusxa ko''chirish', 'authenticated', tg, format('select public.copy_exam(%L)', v_new), -2);
    r := r || pg_temp.run_check('nusxa: yangi qoralama "(nusxa)", vaqtsiz, sinf biriktirilgan', 'authenticated', tg,
      format($q$select count(*) from public.exams e join public.exam_assignments a on a.exam_id = e.id
                where e.copied_from = %L and e.title = 'Yangi imtihon (nusxa)' and e.status = 'draft'
                  and e.start_at is null and a.class_id = %L$q$, v_new, cg), 1);
    r := r || pg_temp.run_check('o''chirish: qoralama o''chiriladi', 'authenticated', tg,
      format('select public.soft_delete_exam(%L)::int', v_new), 1);
    r := r || pg_temp.expect_error('o''chirish: faol imtihonni o''chirib bo''lmaydi (arxivlash kerak)', 'authenticated', tg,
      format('select public.soft_delete_exam(%L)', eg), 'exam_not_draft');
    r := r || pg_temp.expect_error('qulf: faol imtihonda savollar sonini o''zgartirib bo''lmaydi', 'authenticated', tg,
      format($q$select public.save_exam(jsonb_build_object('title', 'Gen: 25/100', 'bankId', %L, 'questionCount', 30,
        'questionPoints', 2, 'durationMinutes', 30, 'maxAttempts', 2, 'startAt', (select start_at from public.exams where id = %L),
        'endAt', (select end_at from public.exams where id = %L), 'classIds', jsonb_build_array(%L)), %L)$q$, bg, eg, eg, cg, eg),
      'exam_locked');
    r := r || pg_temp.expect_error('qulf: to''g''ridan-to''g''ri UPDATE ham bloklanadi (davomiylik)', 'authenticated', tg,
      format('update public.exams set duration_minutes = 90 where id = %L', eg), 'exam_locked');
    r := r || pg_temp.run_check('qulf: faol imtihon nomini o''zgartirish mumkin', 'authenticated', tg,
      format($q$select public.save_exam(jsonb_build_object('title', 'Gen: yangi nom',
        'bankId', %L, 'questionCount', 25, 'questionPoints', 2, 'durationMinutes', 30, 'maxAttempts', 2,
        'startAt', (select start_at from public.exams where id = %L), 'endAt', (select end_at from public.exams where id = %L),
        'classIds', jsonb_build_array(%L)), %L)$q$, bg, eg, eg, cg, eg), -2);
    r := r || pg_temp.run_check('qulf: nom o''zgardi, sozlamalar o''zgarmadi', null, null,
      format($q$select count(*) from public.exams where id = %L and title = 'Gen: yangi nom' and question_count = 25$q$, eg), 1);
    r := r || pg_temp.expect_error('qulf: faol imtihondan sinfni olib tashlab bo''lmaydi', 'authenticated', tg,
      format($q$select public.save_exam(jsonb_build_object('title', 'Gen: yangi nom', 'bankId', %L, 'questionCount', 25,
        'questionPoints', 2, 'durationMinutes', 30, 'maxAttempts', 2, 'startAt', (select start_at from public.exams where id = %L),
        'endAt', (select end_at from public.exams where id = %L), 'classIds', '[]'::jsonb), %L)$q$, bg, eg, eg, eg),
      'exam_locked');
    r := r || pg_temp.expect_error('boshqa o''qituvchi imtihonni tahrirlay olmaydi', 'authenticated', t2,
      format($q$select public.save_exam(jsonb_build_object('title', 'Hack', 'bankId', %L, 'questionCount', 5,
        'questionPoints', 1, 'durationMinutes', 30), %L)$q$, bg, eg), 'bank_forbidden');
    r := r || pg_temp.run_check('ro''yxat: o''qituvchi o''z imtihonlarini ko''radi (holat bo''yicha)', 'authenticated', tg,
      $q$select ((public.list_exams('active') -> 'counts' ->> 'active')::int >= 2)::int$q$, 1);
    r := r || pg_temp.run_check('ro''yxat: boshqa o''qituvchi bu imtihonlarni ko''rmaydi', 'authenticated', t2,
      $q$select (public.list_exams() ->> 'total')::int$q$, 0);

    ------------------------------------------------------------------
    -- 7. Tasodif sifati: CSPRNG tekisligi va Fisher–Yates
    ------------------------------------------------------------------
    select sum((c - 10000.0) ^ 2 / 10000.0), min(v), max(v) into v_chi, v_min, v_max
    from (select v, count(*) c from (select private.crypto_random_int(6) v from generate_series(1, 60000)) a group by v) b;
    r := r || jsonb_build_object('test', 'crypto_random_int(6): 60 000 ta, chi-kvadrat < 20,52 (df=5, p=0,001)',
      'ok', v_chi < 20.52 and v_min = 0 and v_max = 5, 'detail', format('chi² = %s, qiymatlar %s..%s', round(v_chi, 2), v_min, v_max));
    select sum((c - 5000.0) ^ 2 / 5000.0), count(*) into v_chi, v_cnt
    from (select p, count(*) c from (
            select array_to_string(private.crypto_shuffle(array[
              '00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002',
              '00000000-0000-0000-0000-000000000003']::uuid[]), ',') p
            from generate_series(1, 30000)) a group by p) b;
    r := r || jsonb_build_object('test', 'Fisher–Yates: 3 elementning 6 tartibi teng (30 000 ta, chi² < 20,52)',
      'ok', v_chi < 20.52 and v_cnt = 6, 'detail', format('tartiblar %s, chi² = %s', v_cnt, round(v_chi, 2)));

    raise exception using errcode = 'P0001', message = 'ROLLBACK_FIXTURES';
  exception
    when raise_exception then
      if sqlerrm <> 'ROLLBACK_FIXTURES' then raise; end if;
  end;

  insert into gen_results (n, test, ok, detail)
  select ord, x2 ->> 'test', (x2 ->> 'ok')::boolean, x2 ->> 'detail'
  from unnest(r) with ordinality as t(x2, ord);
end
$test$;

select '== JAMI ==' as test,
       format('%s / %s o''tdi', count(*) filter (where ok), count(*)) as natija,
       case when bool_and(ok) then '✅ HAMMASI YASHIL' else '❌ XATO BOR' end as izoh,
       0 as tartib, 0 as n
from gen_results
union all
select format('%s. %s', n, test),
       case when ok then '✅ PASS' else '❌ FAIL' end,
       detail,
       case when ok then 2 else 1 end,
       n
from gen_results
order by tartib, n;
