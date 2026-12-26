-- =====================================================================
-- EduTest Pro — RLS va xavfsizlik testlari
--
-- Ishga tushirish:
--   * Supabase Dashboard → SQL Editor → shu faylni to'liq qo'yib → Run
--   * yoki: psql "$DATABASE_URL" -f supabase/tests/rls_test.sql
--
-- Qanday ishlaydi:
--   1. Vaqtinchalik ikki tashkilot, foydalanuvchilar, bank, imtihon, urinishlar yaratiladi.
--   2. Har bir tekshiruv tegishli rol (anon / authenticated + JWT sub / service_role) nomidan bajariladi.
--   3. Oxirida barcha test ma'lumotlari ROLLBACK qilinadi (bazada iz qolmaydi).
--   4. Natija jadvali: muvaffaqiyatsizlar birinchi chiqadi, eng yuqorida — JAMI.
-- =====================================================================

drop table if exists pg_temp.rls_results;
create temp table rls_results (
  n      integer,
  test   text,
  ok     boolean,
  detail text
);

-- Bitta tekshiruv: p_expect >= 0 — so'rov qaytargan son shu bo'lishi kerak;
--                  p_expect = -1 — so'rov XATO bilan tugashi kerak (taqiq);
--                  p_expect = -2 — so'rov xatosiz bajarilishi kerak.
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

do $test$
declare
  r          jsonb[] := '{}';
  -- tashkilotlar
  orgA uuid := gen_random_uuid();  orgB uuid := gen_random_uuid();
  -- foydalanuvchilar
  adminA uuid := gen_random_uuid(); t1 uuid := gen_random_uuid(); t2 uuid := gen_random_uuid();
  s1 uuid := gen_random_uuid(); s2 uuid := gen_random_uuid(); s3 uuid := gen_random_uuid();
  tB uuid := gen_random_uuid(); sB uuid := gen_random_uuid();
  -- ma'lumotlar
  subjA uuid := gen_random_uuid();
  c1 uuid := gen_random_uuid(); c2 uuid := gen_random_uuid(); cB uuid := gen_random_uuid();
  b1 uuid := gen_random_uuid(); b2 uuid := gen_random_uuid();
  q1 uuid := gen_random_uuid(); q2 uuid := gen_random_uuid();
  q1o1 uuid := gen_random_uuid(); q1o2 uuid := gen_random_uuid();
  q2o1 uuid := gen_random_uuid(); q2o2 uuid := gen_random_uuid();
  e1 uuid := gen_random_uuid(); e2 uuid := gen_random_uuid(); e3 uuid := gen_random_uuid();
  a1 uuid := gen_random_uuid(); a2 uuid := gen_random_uuid(); a3 uuid := gen_random_uuid();
  aq1 uuid := gen_random_uuid(); aq2 uuid := gen_random_uuid(); aq3 uuid := gen_random_uuid();
  n1 uuid := gen_random_uuid(); n2 uuid := gen_random_uuid();
  newT uuid := gen_random_uuid(); gone uuid := gen_random_uuid();
  -- 4-bosqich: server yaratadigan o'quvchilar
  ns1 uuid := gen_random_uuid(); ns2 uuid := gen_random_uuid(); ns3 uuid := gen_random_uuid();
  ns4 uuid := gen_random_uuid();
  -- 5-bosqich: import ishlari va qo'shimcha bank
  jb uuid := gen_random_uuid(); jb2 uuid := gen_random_uuid(); b3 uuid := gen_random_uuid();
  jb3 uuid := gen_random_uuid();
  u uuid;
  snap1 jsonb; snap2 jsonb;
begin
  begin  -- ichki blok: oxirida ataylab xato bilan ROLLBACK qilinadi
    ------------------------------------------------------------------
    -- FIXTURE'lar
    ------------------------------------------------------------------
    insert into public.organizations (id, name, slug) values
      (orgA, 'Test A', 'rls-test-a-' || substr(orgA::text, 1, 8)),
      (orgB, 'Test B', 'rls-test-b-' || substr(orgB::text, 1, 8));

    foreach u in array array[adminA, t1, t2, s1, s2, s3, tB, sB, newT, gone, ns1, ns2, ns3, ns4] loop
      insert into auth.users (id, aud, role, email, created_at, updated_at)
      values (u, 'authenticated', 'authenticated', u::text || '@rls.test', now(), now());
    end loop;

    insert into public.profiles (id, organization_id, login, full_name) values
      (adminA, orgA, 'admin.a', 'Admin A'), (t1, orgA, 'teacher.1', 'Teacher 1'),
      (t2, orgA, 'teacher.2', 'Teacher 2'), (s1, orgA, 'student.1', 'Student 1'),
      (s2, orgA, 'student.2', 'Student 2'), (s3, orgA, 'student.3', 'Student 3'),
      (tB, orgB, 'teacher.b', 'Teacher B'), (sB, orgB, 'student.b', 'Student B'),
      (gone, orgA, 'gone.user', 'O''chiriladigan');

    insert into public.organization_members (organization_id, user_id, role) values
      (orgA, adminA, 'admin'), (orgA, t1, 'teacher'), (orgA, t2, 'teacher'),
      (orgA, s1, 'student'), (orgA, s2, 'student'), (orgA, s3, 'student'),
      (orgB, tB, 'teacher'), (orgB, sB, 'student'), (orgA, gone, 'student');

    insert into public.subjects (id, organization_id, name) values (subjA, orgA, 'Informatika');

    insert into public.classes (id, organization_id, name, academic_year, teacher_id) values
      (c1, orgA, '9-A', '2026-2027', t1), (c2, orgA, '9-B', '2026-2027', t2),
      (cB, orgB, '9-A', '2026-2027', tB);
    insert into public.class_students (class_id, student_id) values (c1, s1), (c2, s2), (cB, sB);

    insert into public.question_banks (id, organization_id, owner_id, subject_id, title) values
      (b1, orgA, t1, subjA, 'Bank T1'), (b2, orgA, t2, subjA, 'Bank T2');
    insert into public.questions (id, bank_id, text, points) values
      (q1, b1, '2+2=?', 2), (q2, b2, '3+3=?', 1);
    insert into public.question_options (id, question_id, position, text) values
      (q1o1, q1, 1, '4'), (q1o2, q1, 2, '5'), (q2o1, q2, 1, '6'), (q2o2, q2, 2, '7');
    insert into public.question_answer_keys (question_id, correct_option_id) values
      (q1, q1o1), (q2, q2o1);

    insert into public.exams (id, organization_id, bank_id, subject_id, created_by, title, status,
                              duration_minutes, start_at, end_at, question_count) values
      (e1, orgA, b1, subjA, t1, 'Exam T1 active', 'active', 30, now() - interval '1 hour', now() + interval '1 day', 1),
      (e2, orgA, b2, subjA, t2, 'Exam T2 active', 'active', 30, now() - interval '1 hour', now() + interval '1 day', 1),
      (e3, orgA, b1, subjA, t1, 'Exam T1 draft',  'draft',  30, null, null, 1);
    insert into public.exam_assignments (exam_id, class_id, student_id) values
      (e1, c1, null), (e2, null, s2), (e3, c1, null);

    snap1 := jsonb_build_object('text', '2+2=?', 'type', 'mcq', 'points', 2, 'options',
               jsonb_build_array(jsonb_build_object('id', q1o1, 'position', 1, 'text', '4'),
                                 jsonb_build_object('id', q1o2, 'position', 2, 'text', '5')));
    snap2 := jsonb_build_object('text', '3+3=?', 'type', 'mcq', 'points', 1, 'options',
               jsonb_build_array(jsonb_build_object('id', q2o1, 'position', 1, 'text', '6'),
                                 jsonb_build_object('id', q2o2, 'position', 2, 'text', '7')));

    insert into public.exam_attempts (id, organization_id, exam_id, student_id, attempt_no, started_at, deadline_at) values
      (a1, orgA, e1, s1, 1, now(), now() + interval '30 minutes'),
      (a2, orgA, e2, s2, 1, now(), now() + interval '30 minutes'),
      (a3, orgA, e1, s1, 2, now() - interval '2 hours', now() - interval '1 hour');   -- muddati o'tgan
    insert into public.attempt_questions (id, attempt_id, question_id, position, points, snapshot) values
      (aq1, a1, q1, 1, 2, snap1), (aq2, a2, q2, 1, 1, snap2), (aq3, a3, q1, 1, 2, snap1);
    insert into public.student_answers (attempt_id, attempt_question_id, selected_option_id) values
      (a1, aq1, q1o1),   -- to'g'ri javob
      (a2, aq2, q2o2);   -- noto'g'ri javob
    update public.exam_attempts set status = 'submitted', submitted_at = now() where id = a1;

    insert into public.notifications (id, organization_id, user_id, type, title) values
      (n1, orgA, s1, 'info', 'S1 uchun'), (n2, orgA, s2, 'info', 'S2 uchun');
    insert into public.audit_logs (organization_id, actor_id, action, status) values
      (orgA, adminA, 'test.fixture', 'success'), (orgB, tB, 'test.fixture', 'success'),
      (orgA, gone, 'test.fixture.gone', 'success');

    ------------------------------------------------------------------
    -- 1. anon — hech narsa
    ------------------------------------------------------------------
    r := r || pg_temp.run_check('anon: profiles o''qiy olmaydi', 'anon', null,
      'select count(*) from public.profiles', -1);
    r := r || pg_temp.run_check('anon: question_answer_keys o''qiy olmaydi', 'anon', null,
      'select count(*) from public.question_answer_keys', -1);
    r := r || pg_temp.run_check('anon: exams o''qiy olmaydi', 'anon', null,
      'select count(*) from public.exams', -1);
    r := r || pg_temp.run_check('anon: private funksiyalarni chaqira olmaydi', 'anon', null,
      format('select private.is_org_admin(%L)', orgA), -1);

    ------------------------------------------------------------------
    -- 2. student (s1)
    ------------------------------------------------------------------
    r := r || pg_temp.run_check('student: faqat o''z profilini ko''radi', 'authenticated', s1,
      'select count(*) from public.profiles', 1);
    r := r || pg_temp.run_check('student: question_answer_keys o''qiy OLMAYDI', 'authenticated', s1,
      'select count(*) from public.question_answer_keys', 0);
    r := r || pg_temp.run_check('student: questions o''qiy olmaydi', 'authenticated', s1,
      'select count(*) from public.questions', 0);
    r := r || pg_temp.run_check('student: question_options o''qiy olmaydi', 'authenticated', s1,
      'select count(*) from public.question_options', 0);
    r := r || pg_temp.run_check('student: question_banks o''qiy olmaydi', 'authenticated', s1,
      'select count(*) from public.question_banks', 0);
    r := r || pg_temp.run_check('student: faqat tayinlangan, qoralama bo''lmagan imtihon', 'authenticated', s1,
      'select count(*) from public.exams', 1);
    r := r || pg_temp.run_check('student: o''z tayinlovlari (qoralamasiz)', 'authenticated', s1,
      'select count(*) from public.exam_assignments', 1);
    r := r || pg_temp.run_check('student: faqat o''z urinishlari', 'authenticated', s1,
      'select count(*) from public.exam_attempts', 2);
    r := r || pg_temp.run_check('student: boshqa o''quvchi urinishini o''qiy OLMAYDI', 'authenticated', s1,
      format('select count(*) from public.exam_attempts where id = %L', a2), 0);
    r := r || pg_temp.run_check('student: boshqa o''quvchi savollarini o''qiy olmaydi', 'authenticated', s1,
      format('select count(*) from public.attempt_questions where attempt_id = %L', a2), 0);
    r := r || pg_temp.run_check('student: boshqa o''quvchi javoblarini o''qiy olmaydi', 'authenticated', s1,
      format('select count(*) from public.student_answers where attempt_id = %L', a2), 0);
    r := r || pg_temp.run_check('student: o''z urinish savollarini ko''radi', 'authenticated', s1,
      format('select count(*) from public.attempt_questions where attempt_id = %L', a1), 1);
    r := r || pg_temp.run_check('student: javob yoza olmaydi (faqat server orqali)', 'authenticated', s1,
      format('insert into public.student_answers (attempt_id, attempt_question_id, selected_option_id) values (%L, %L, %L)', a1, aq1, q1o2), -1);
    r := r || pg_temp.run_check('student: o''z ballini o''zgartira olmaydi', 'authenticated', s1,
      format('update public.exam_attempts set score = 100 where id = %L', a1), -1);
    r := r || pg_temp.run_check('student: natija yarata olmaydi', 'authenticated', s1,
      format('insert into public.exam_results (organization_id, attempt_id, exam_id, student_id, score, max_score, percent, correct_count, wrong_count, unanswered_count, passed) values (%L,%L,%L,%L,2,2,100,1,0,0,true)', orgA, a1, e1, s1), -1);
    r := r || pg_temp.run_check('student: grade_attempt chaqira olmaydi', 'authenticated', s1,
      format('select count(*) from public.grade_attempt(%L)', a1), -1);
    r := r || pg_temp.run_check('student: bank yarata olmaydi', 'authenticated', s1,
      format('insert into public.question_banks (organization_id, owner_id, title) values (%L, %L, %L)', orgA, s1, 'hack'), -1);
    r := r || pg_temp.run_check('student: audit_logs o''qiy olmaydi', 'authenticated', s1,
      'select count(*) from public.audit_logs', 0);
    r := r || pg_temp.run_check('student: faqat o''z sinfi', 'authenticated', s1,
      'select count(*) from public.classes', 1);
    r := r || pg_temp.run_check('student: o''z bildirishnomasini o''qildi qiladi', 'authenticated', s1,
      format('with u as (update public.notifications set read_at = now() where id = %L returning 1) select count(*) from u', n1), 1);
    r := r || pg_temp.run_check('student: boshqaning bildirishnomasini o''zgartira olmaydi', 'authenticated', s1,
      format('with u as (update public.notifications set read_at = now() where id = %L returning 1) select count(*) from u', n2), 0);
    r := r || pg_temp.run_check('student: profilini o''zgartira olmaydi (rol/faollik)', 'authenticated', s1,
      format('update public.organization_members set role = %L where user_id = %L', 'admin', s1), -1);

    ------------------------------------------------------------------
    -- 3. teacher (t1)
    ------------------------------------------------------------------
    r := r || pg_temp.run_check('teacher: faqat o''z banki', 'authenticated', t1,
      'select count(*) from public.question_banks', 1);
    r := r || pg_temp.run_check('teacher: faqat o''z bankining javob kalitlari', 'authenticated', t1,
      'select count(*) from public.question_answer_keys', 1);
    r := r || pg_temp.run_check('teacher: boshqa o''qituvchi kalitini ko''rmaydi', 'authenticated', t1,
      format('select count(*) from public.question_answer_keys where question_id = %L', q2), 0);
    r := r || pg_temp.run_check('teacher: faqat o''z imtihonlari (qoralama ham)', 'authenticated', t1,
      'select count(*) from public.exams', 2);
    r := r || pg_temp.run_check('teacher: faqat o''z imtihoni urinishlari', 'authenticated', t1,
      'select count(*) from public.exam_attempts', 2);
    r := r || pg_temp.run_check('teacher: o''zi + o''z sinfi o''quvchilari profili', 'authenticated', t1,
      'select count(*) from public.profiles', 2);
    r := r || pg_temp.run_check('teacher: boshqa sinf o''quvchisini ko''rmaydi', 'authenticated', t1,
      format('select count(*) from public.profiles where id = %L', s2), 0);
    r := r || pg_temp.run_check('teacher: o''z bankiga savol qo''sha oladi', 'authenticated', t1,
      format('with i as (insert into public.questions (bank_id, text) values (%L, %L) returning 1) select count(*) from i', b1, 'Yangi savol'), 1);
    r := r || pg_temp.run_check('teacher: boshqa o''qituvchi bankiga savol qo''sha olmaydi', 'authenticated', t1,
      format('insert into public.questions (bank_id, text) values (%L, %L)', b2, 'hack'), -1);
    r := r || pg_temp.run_check('teacher: boshqa tashkilotda bank yarata olmaydi', 'authenticated', t1,
      format('insert into public.question_banks (organization_id, owner_id, title) values (%L, %L, %L)', orgB, t1, 'hack'), -1);
    r := r || pg_temp.run_check('teacher: boshqa nomidan bank yarata olmaydi', 'authenticated', t1,
      format('insert into public.question_banks (organization_id, owner_id, title) values (%L, %L, %L)', orgA, t2, 'hack'), -1);
    r := r || pg_temp.run_check('teacher: boshqa tashkilot o''quvchisini sinfga qo''sha olmaydi', 'authenticated', t1,
      format('insert into public.class_students (class_id, student_id) values (%L, %L)', c1, sB), -1);
    r := r || pg_temp.run_check('teacher: o''z sinfiga o''z tashkiloti o''quvchisini qo''sha oladi', 'authenticated', t1,
      format('with i as (insert into public.class_students (class_id, student_id) values (%L, %L) returning 1) select count(*) from i', c1, s3), 1);
    r := r || pg_temp.run_check('teacher: imtihonni boshqa sinfga tayinlay olmaydi', 'authenticated', t1,
      format('insert into public.exam_assignments (exam_id, class_id) values (%L, %L)', e1, c2), -1);
    r := r || pg_temp.run_check('teacher: boshqa o''qituvchi imtihonini o''zgartira olmaydi', 'authenticated', t1,
      format('with u as (update public.exams set title = %L where id = %L returning 1) select count(*) from u', 'hack', e2), 0);
    r := r || pg_temp.run_check('teacher: urinish natijasini o''zgartira olmaydi', 'authenticated', t1,
      format('update public.exam_attempts set score = 0 where id = %L', a1), -1);
    r := r || pg_temp.run_check('teacher: audit_logs o''qiy olmaydi', 'authenticated', t1,
      'select count(*) from public.audit_logs', 0);
    r := r || pg_temp.run_check('teacher (boshqa tashkilot): A imtihonlarini ko''rmaydi', 'authenticated', tB,
      'select count(*) from public.exams', 0);
    r := r || pg_temp.run_check('teacher (boshqa tashkilot): A fanlarini ko''rmaydi', 'authenticated', tB,
      format('select count(*) from public.subjects where organization_id = %L', orgA), 0);

    ------------------------------------------------------------------
    -- 4. admin (adminA)
    ------------------------------------------------------------------
    r := r || pg_temp.run_check('admin: o''z tashkilotidagi barcha banklar', 'authenticated', adminA,
      'select count(*) from public.question_banks', 2);
    r := r || pg_temp.run_check('admin: o''z tashkiloti audit jurnali', 'authenticated', adminA,
      'select count(*) from public.audit_logs', 2);
    r := r || pg_temp.run_check('admin: boshqa tashkilot ma''lumotini ko''rmaydi', 'authenticated', adminA,
      format('select count(*) from public.profiles where organization_id = %L', orgB), 0);

    ------------------------------------------------------------------
    -- 5. Baza darajasidagi invariantlar (service_role — RLS'ni chetlab o'tsa ham)
    ------------------------------------------------------------------
    r := r || pg_temp.run_check('invariant: snapshot''ga to''g''ri javob yozib bo''lmaydi', 'service_role', null,
      format('insert into public.attempt_questions (attempt_id, question_id, position, points, snapshot) values (%L, %L, 2, 1, %L)',
             a2, q1, jsonb_build_object('text', 'x', 'options', jsonb_build_array(), 'correct_option_id', q1o1)), -1);
    r := r || pg_temp.run_check('invariant: snapshot o''zgarmas', 'service_role', null,
      format('update public.attempt_questions set snapshot = %L where id = %L', snap2, aq1), -1);
    r := r || pg_temp.run_check('invariant: muddati o''tgan urinishga javob yozib bo''lmaydi', 'service_role', null,
      format('insert into public.student_answers (attempt_id, attempt_question_id, selected_option_id) values (%L, %L, %L)', a3, aq3, q1o1), -1);
    r := r || pg_temp.run_check('invariant: yopilgan urinish javobini o''zgartirib bo''lmaydi', 'service_role', null,
      format('update public.student_answers set selected_option_id = %L where attempt_question_id = %L', q1o2, aq1), -1);
    r := r || pg_temp.run_check('invariant: savolga tegishli bo''lmagan variant rad etiladi', 'service_role', null,
      format('update public.student_answers set selected_option_id = %L where attempt_question_id = %L', q1o1, aq2), -1);
    r := r || pg_temp.run_check('invariant: audit_logs dan o''chirib bo''lmaydi', 'service_role', null,
      'delete from public.audit_logs', -1);
    r := r || pg_temp.run_check('invariant: boshqa savol varianti kalit bo''la olmaydi', 'service_role', null,
      format('update public.question_answer_keys set correct_option_id = %L where question_id = %L', q2o1, q1), -1);

    ------------------------------------------------------------------
    -- 6. RPC: grade_attempt (service_role)
    ------------------------------------------------------------------
    r := r || pg_temp.run_check('grade_attempt: to''g''ri javob uchun to''liq ball (2)', 'service_role', null,
      format('select (public.grade_attempt(%L)).score::int', a1), 2);
    r := r || pg_temp.run_check('grade_attempt: idempotent — qayta chaqiruv yangi natija yaratmaydi', 'service_role', null,
      format('select count(*) from (select public.grade_attempt(%L) union all select public.grade_attempt(%L)) x, public.exam_results er where er.attempt_id = %L', a1, a1, a1), 2);
    r := r || pg_temp.run_check('grade_attempt: tugamagan urinishni baholamaydi', 'service_role', null,
      format('select count(*) from public.grade_attempt(%L)', a2), -1);
    r := r || pg_temp.run_check('grade_attempt: muddati o''tganni 0 ball bilan baholaydi', 'service_role', null,
      format('select (public.grade_attempt(%L)).score::int', a3), 0);
    r := r || pg_temp.run_check('student: baholangandan keyin o''z natijasini ko''radi', 'authenticated', s1,
      'select count(*) from public.exam_results', 2);
    r := r || pg_temp.run_check('student: boshqaning natijasini ko''rmaydi', 'authenticated', s2,
      format('select count(*) from public.exam_results where student_id = %L', s1), 0);

    ------------------------------------------------------------------
    -- 7. Tuzilma tekshiruvlari
    ------------------------------------------------------------------
    r := r || pg_temp.run_check('tuzilma: RLS o''chiq public jadval yo''q', null, null,
      $q$select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity$q$, 0);
    -- Faqat loyiha funksiyalari: private sxemasi + public.grade_attempt
    -- (Supabase o'zi public'ga qo'shadigan funksiyalar hisobga olinmaydi).
    r := r || pg_temp.run_check('tuzilma: SECURITY DEFINER funksiyalarda search_path='''' ', null, null,
      $q$select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where p.prosecdef
           and (n.nspname = 'private' or (n.nspname = 'public' and p.proname = any (array[
             'grade_attempt', 'auth_throttle_status', 'auth_throttle_hit', 'auth_throttle_reset',
             'resolve_login_email', 'register_organization', 'create_students', 'update_student',
             'set_student_active', 'soft_delete_student', 'taken_logins', 'soft_delete_class',
             'ensure_subject', 'soft_delete_bank', 'question_in_use',
             'sync_exam_statuses', 'start_exam_attempt', 'soft_delete_exam',
             'get_attempt_state', 'save_answer', 'attempt_heartbeat', 'submit_attempt',
             'log_attempt_event', 'get_attempt_review', 'expire_overdue_attempts',
             'teacher_results', 'teacher_results_filters', 'teacher_attempt_detail', 'exam_item_analysis',
             'mark_notifications_read', 'teacher_audit_log'])))
           and not coalesce(p.proconfig @> array['search_path=""'], false)$q$, 0);
    r := r || pg_temp.run_check('tuzilma: loyihaning barcha SECURITY DEFINER funksiyalari topildi (57)', null, null,
      $q$select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where p.prosecdef
           and (n.nspname = 'private' or (n.nspname = 'public' and p.proname = any (array[
             'grade_attempt', 'auth_throttle_status', 'auth_throttle_hit', 'auth_throttle_reset',
             'resolve_login_email', 'register_organization', 'create_students', 'update_student',
             'set_student_active', 'soft_delete_student', 'taken_logins', 'soft_delete_class',
             'ensure_subject', 'soft_delete_bank', 'question_in_use',
             'sync_exam_statuses', 'start_exam_attempt', 'soft_delete_exam',
             'get_attempt_state', 'save_answer', 'attempt_heartbeat', 'submit_attempt',
             'log_attempt_event', 'get_attempt_review', 'expire_overdue_attempts',
             'teacher_results', 'teacher_results_filters', 'teacher_attempt_detail', 'exam_item_analysis',
             'mark_notifications_read', 'teacher_audit_log'])))$q$, 57);

    ------------------------------------------------------------------
    -- 8. Autentifikatsiya yordamchilari (2-bosqich)
    ------------------------------------------------------------------
    r := r || pg_temp.run_check('auth: anon login→email aniqlay olmaydi', 'anon', null,
      'select public.resolve_login_email(''x'', ''y'')', -1);
    r := r || pg_temp.run_check('auth: student throttle''ni chetlab o''ta olmaydi', 'authenticated', s1,
      format('select public.auth_throttle_reset(%L)', 'id:x'), -1);
    r := r || pg_temp.run_check('auth: student auth_throttle jadvalini ko''ra olmaydi', 'authenticated', s1,
      'select count(*) from public.auth_throttle', -1);
    r := r || pg_temp.run_check('auth: student tashkilot ro''yxatdan o''tkaza olmaydi', 'authenticated', s1,
      format('select public.register_organization(%L, %L, %L, %L, %L)', s1, 'X', 'x-org', 'X', 'xx'), -1);
    r := r || pg_temp.run_check('auth: server login→email aniqlaydi', 'service_role', null,
      format('select count(*) from (select public.resolve_login_email(%L, %L) e) z where e = %L',
             (select slug from public.organizations where id = orgA), 'STUDENT.1', s1::text || '@rls.test'), 1);
    r := r || pg_temp.run_check('auth: noma''lum login uchun null', 'service_role', null,
      format('select count(*) from (select public.resolve_login_email(%L, %L) e) z where e is null',
             (select slug from public.organizations where id = orgA), 'no.such.user'), 1);
    r := r || pg_temp.run_check('auth: 4 ta xato — hali blok yo''q', 'service_role', null,
      $q$select count(*) from (select public.auth_throttle_hit('id:rls-test', 5, 900, 900) l
         from generate_series(1, 4)) z where l is not null$q$, 0);
    r := r || pg_temp.run_check('auth: 5-xatodan keyin bloklanadi', 'service_role', null,
      $q$select count(*) from (select public.auth_throttle_hit('id:rls-test', 5, 900, 900) l) z
         where l > now() + interval '14 minutes'$q$, 1);
    r := r || pg_temp.run_check('auth: blok holati ko''rinadi (login yoki IP kaliti bo''yicha)', 'service_role', null,
      $q$select count(*) from (select public.auth_throttle_status(array['ip:none', 'id:rls-test']) l) z where l is not null$q$, 1);
    -- blok muddatini sun'iy ravishda o'tkazib yuboramiz
    r := r || pg_temp.run_check('auth: (tayyorlov) blok muddati o''tdi', null, null,
      $q$with x as (update public.auth_throttle set locked_until = now() - interval '1 second'
         where key = 'id:rls-test' returning 1) select count(*) from x$q$, 1);
    r := r || pg_temp.run_check('auth: blok tugagach yangi xato darhol bloklamaydi', 'service_role', null,
      $q$select count(*) from (select public.auth_throttle_hit('id:rls-test', 5, 900, 900) l) z where l is null$q$, 1);
    r := r || pg_temp.run_check('auth: blok tugagach hisob 1 dan boshlanadi', null, null,
      $q$select count(*) from public.auth_throttle where key = 'id:rls-test' and failures = 1 and locked_until is null$q$, 1);
    r := r || pg_temp.run_check('auth: (tayyorlov) qayta bloklash', 'service_role', null,
      $q$select count(*) from (select public.auth_throttle_hit('id:rls-test', 5, 900, 900) l
         from generate_series(1, 4)) z where l is not null$q$, 1);
    r := r || pg_temp.run_check('auth: reset chaqiriladi', 'service_role', null,
      $q$select public.auth_throttle_reset('id:rls-test')$q$, -2);
    r := r || pg_temp.run_check('auth: resetdan keyin blok yo''q', 'service_role', null,
      $q$select count(*) from (select public.auth_throttle_status(array['id:rls-test']) l) s where s.l is null$q$, 1);
    r := r || pg_temp.run_check('auth: ro''yxatdan o''tish tashkilot ID qaytaradi', 'service_role', null,
      format($q$select count(*) from (select public.register_organization(%L, 'Yangi maktab', %L, 'Yangi O''qituvchi', 'Yangi.Teacher') o) z
         where o is not null$q$, newT, 'rls-new-' || substr(newT::text, 1, 8)), 1);
    r := r || pg_temp.run_check('auth: yangi o''qituvchi — owner, login kichik harfda, parol almashtirish shart emas', null, null,
      format($q$select count(*) from public.organization_members m
         join public.profiles p on p.id = m.user_id
         join public.organizations o on o.id = m.organization_id
         where m.user_id = %L and m.role = 'owner' and p.login = 'yangi.teacher'
           and not p.must_change_password and o.slug = %L$q$, newT, 'rls-new-' || substr(newT::text, 1, 8)), 1);
    r := r || pg_temp.run_check('auth: band tashkilot kodi bilan ro''yxatdan o''tib bo''lmaydi', 'service_role', null,
      format('select public.register_organization(%L, %L, %L, %L, %L)',
             tB, 'Dublikat', (select slug from public.organizations where id = orgA), 'X', 'dup.user'), -1);
    r := r || pg_temp.run_check('audit: jurnal yozuvi bor foydalanuvchini o''chirish mumkin', null, null,
      format('with d as (delete from auth.users where id = %L returning 1) select count(*) from d', gone), 1);
    r := r || pg_temp.run_check('audit: o''chirilgan foydalanuvchi yozuvi jurnalda saqlanib qoladi', null, null,
      format('select count(*) from public.audit_logs where actor_id = %L', gone), 1);
    r := r || pg_temp.run_check('tuzilma: anon''da public jadvallarga hech qanday huquq yo''q', null, null,
      $q$select count(*) from information_schema.role_table_grants
         where grantee = 'anon' and table_schema = 'public'$q$, 0);

    ------------------------------------------------------------------
    -- 9. Dashboardlar (3-bosqich) — RLS ostida
    ------------------------------------------------------------------
    r := r || pg_temp.run_check('dashboard: anon chaqira olmaydi', 'anon', null,
      'select public.dashboard_teacher()', -1);
    r := r || pg_temp.run_check('dashboard(t1): o''quvchilar soni (o''z sinfi) = 2', 'authenticated', t1,
      $q$select (public.dashboard_teacher() -> 'stats' ->> 'students')::int$q$, 2);
    r := r || pg_temp.run_check('dashboard(t1): sinflar = 1, banklar = 1', 'authenticated', t1,
      $q$select ((d -> 'stats' ->> 'classes')::int * 10 + (d -> 'stats' ->> 'banks')::int)
         from (select public.dashboard_teacher() d) x$q$, 11);
    r := r || pg_temp.run_check('dashboard(t1): imtihonlar = 2 (qoralama ham), faol = 1', 'authenticated', t1,
      $q$select ((d -> 'stats' ->> 'exams')::int * 10 + (d -> 'stats' ->> 'activeExams')::int)
         from (select public.dashboard_teacher() d) x$q$, 21);
    r := r || pg_temp.run_check('dashboard(t1): o''rtacha ball = 50 (100% va 0%)', 'authenticated', t1,
      $q$select (public.dashboard_teacher() -> 'stats' ->> 'averagePercent')::numeric::int$q$, 50);
    r := r || pg_temp.run_check('dashboard(t1): sinf va top o''quvchi grafiklari to''ldirilgan', 'authenticated', t1,
      $q$select jsonb_array_length(d -> 'classAverages') + jsonb_array_length(d -> 'topStudents')
         from (select public.dashboard_teacher() d) x$q$, 2);
    r := r || pg_temp.run_check('dashboard(t2): boshqa o''qituvchi natijalarini ko''rmaydi', 'authenticated', t2,
      $q$select coalesce((public.dashboard_teacher() -> 'stats' ->> 'results')::int, 0)$q$, 0);
    r := r || pg_temp.run_check('dashboard(tB): boshqa tashkilot imtihonlari 0', 'authenticated', tB,
      $q$select (public.dashboard_teacher() -> 'stats' ->> 'exams')::int$q$, 0);
    r := r || pg_temp.run_check('dashboard(admin): tashkilotdagi barcha imtihonlar (3)', 'authenticated', adminA,
      $q$select (public.dashboard_teacher() -> 'stats' ->> 'exams')::int$q$, 3);
    r := r || pg_temp.run_check('dashboard(s1): o''z profili', 'authenticated', s1,
      $q$select count(*) from (select public.dashboard_student() d) x where d -> 'profile' ->> 'login' = 'student.1'$q$, 1);
    r := r || pg_temp.run_check('dashboard(s1): urinishlar tugagan — "Boshlash" yo''q', 'authenticated', s1,
      $q$select count(*) from jsonb_array_elements((select public.dashboard_student()) -> 'exams') e
         where (e ->> 'canStart')::boolean$q$, 0);
    r := r || pg_temp.run_check('dashboard(s2): ochiq urinish — "Davom etish" mumkin', 'authenticated', s2,
      $q$select count(*) from jsonb_array_elements((select public.dashboard_student()) -> 'exams') e
         where (e ->> 'canStart')::boolean and (e ->> 'hasOpenAttempt')::boolean$q$, 1);
    r := r || pg_temp.run_check('dashboard(s1): tarixda 2 ta natija (ball bilan)', 'authenticated', s1,
      $q$select count(*) from jsonb_array_elements((select public.dashboard_student()) -> 'history') h
         where h ->> 'percent' is not null$q$, 2);
    r := r || pg_temp.run_check('dashboard(s2): boshqa o''quvchi tarixi ko''rinmaydi', 'authenticated', s2,
      $q$select jsonb_array_length((select public.dashboard_student()) -> 'history')$q$, 0);

    ------------------------------------------------------------------
    -- 10. show_results qoidasi bazada
    ------------------------------------------------------------------
    r := r || pg_temp.run_check('natija: student urinish ballini (score) o''qiy olmaydi', 'authenticated', s1,
      'select count(score) from public.exam_attempts', -1);
    r := r || pg_temp.run_check('(tayyorlov) imtihon natijasi "hech qachon" ko''rsatilmaydi', null, null,
      format($q$with u as (update public.exams set show_results = 'never' where id = %L returning 1) select count(*) from u$q$, e1), 1);
    r := r || pg_temp.run_check('natija: "never" — student natijani ko''rmaydi', 'authenticated', s1,
      'select count(*) from public.exam_results', 0);
    r := r || pg_temp.run_check('natija: "never" — student to''g''ri/noto''g''ri javobni ko''rmaydi', 'authenticated', s1,
      format('select count(*) from public.student_answers where attempt_id = %L', a1), 0);
    r := r || pg_temp.run_check('natija: "never" — dashboard tarixida ball yo''q', 'authenticated', s1,
      $q$select count(*) from jsonb_array_elements((select public.dashboard_student()) -> 'history') h
         where h ->> 'percent' is not null$q$, 0);
    r := r || pg_temp.run_check('natija: "never" — o''qituvchi baribir ko''radi', 'authenticated', t1,
      'select count(*) from public.exam_results', 2);
    r := r || pg_temp.run_check('(tayyorlov) "oyna tugagach", oyna hali ochiq', null, null,
      format($q$with u as (update public.exams set show_results = 'after_end' where id = %L returning 1) select count(*) from u$q$, e1), 1);
    r := r || pg_temp.run_check('natija: "after_end" oyna ochiq — ko''rinmaydi', 'authenticated', s1,
      'select count(*) from public.exam_results', 0);
    r := r || pg_temp.run_check('(tayyorlov) oyna yopildi', null, null,
      format($q$with u as (update public.exams set start_at = now() - interval '2 days', end_at = now() - interval '1 day'
         where id = %L returning 1) select count(*) from u$q$, e1), 1);
    r := r || pg_temp.run_check('natija: "after_end" oyna yopilgach — ko''rinadi', 'authenticated', s1,
      'select count(*) from public.exam_results', 2);

    ------------------------------------------------------------------
    -- 11. Sinflar va o'quvchilar (4-bosqich)
    ------------------------------------------------------------------
    r := r || pg_temp.run_check('o''quvchi: authenticated create_students''ni chaqira olmaydi', 'authenticated', adminA,
      format($q$select public.create_students(%L, %L, '[{"user_id":"%s","login":"x.hack","first_name":"A","last_name":"B","class_id":"%s"}]')$q$,
        adminA, orgA, ns1, c1), -1);
    r := r || pg_temp.run_check('o''quvchi: anon ro''yxatni ko''ra olmaydi', 'anon', null,
      'select public.list_students()', -1);
    r := r || pg_temp.run_check('o''quvchi: t1 o''z sinfiga yaratadi', 'service_role', null,
      format($q$select public.create_students(%L, %L, '[{"user_id":"%s","login":"New.One","first_name":" Ali ","last_name":"Valiyev","class_id":"%s"}]')$q$,
        t1, orgA, ns1, c1), 1);
    r := r || pg_temp.run_check('o''quvchi: login kichik harfga, ism trim, full_name = "Familiya Ism"', null, null,
      format($q$select count(*) from public.profiles where id = %L and login = 'new.one'
         and first_name = 'Ali' and full_name = 'Valiyev Ali' and must_change_password$q$, ns1), 1);
    r := r || pg_temp.run_check('o''quvchi: yangi o''quvchi a''zo (student) va sinfda', null, null,
      format($q$select count(*) from public.organization_members m join public.class_students cs on cs.student_id = m.user_id
         where m.user_id = %L and m.role = 'student' and cs.class_id = %L$q$, ns1, c1), 1);
    r := r || pg_temp.run_check('o''quvchi: t1 boshqa o''qituvchi sinfiga yarata olmaydi', 'service_role', null,
      format($q$select public.create_students(%L, %L, '[{"user_id":"%s","login":"x.two","first_name":"A","last_name":"B","class_id":"%s"}]')$q$,
        t1, orgA, ns2, c2), -1);
    r := r || pg_temp.run_check('o''quvchi: boshqa tashkilot sinfiga yaratib bo''lmaydi', 'service_role', null,
      format($q$select public.create_students(%L, %L, '[{"user_id":"%s","login":"x.two","first_name":"A","last_name":"B","class_id":"%s"}]')$q$,
        adminA, orgA, ns2, cB), -1);
    r := r || pg_temp.run_check('o''quvchi: boshqa tashkilot o''qituvchisi (tB) orgA''da yarata olmaydi', 'service_role', null,
      format($q$select public.create_students(%L, %L, '[{"user_id":"%s","login":"x.two","first_name":"A","last_name":"B","class_id":"%s"}]')$q$,
        tB, orgA, ns2, c1), -1);
    r := r || pg_temp.run_check('o''quvchi: student amal bajaruvchi bo''la olmaydi', 'service_role', null,
      format($q$select public.create_students(%L, %L, '[{"user_id":"%s","login":"x.two","first_name":"A","last_name":"B","class_id":"%s"}]')$q$,
        s1, orgA, ns2, c1), -1);
    r := r || pg_temp.run_check('import: takroriy login — butun partiya rad etiladi', 'service_role', null,
      format($q$select public.create_students(%L, %L, '[
          {"user_id":"%s","login":"ok.row","first_name":"A","last_name":"B","class_id":"%s"},
          {"user_id":"%s","login":"student.1","first_name":"C","last_name":"D","class_id":"%s"}]')$q$,
        t1, orgA, ns2, c1, ns3, c1), -1);
    r := r || pg_temp.run_check('import: rad etilgan partiyadan hech narsa saqlanmadi (tranzaksiya)', null, null,
      format('select count(*) from public.profiles where id in (%L, %L)', ns2, ns3), 0);
    r := r || pg_temp.run_check('import: 2 ta to''g''ri qator bitta chaqiruvda', 'service_role', null,
      format($q$select public.create_students(%L, %L, '[
          {"user_id":"%s","login":"ok.row","first_name":"A","last_name":"B","class_id":"%s"},
          {"user_id":"%s","login":"ok.row2","first_name":"C","last_name":"D","class_id":"%s"}]')$q$,
        adminA, orgA, ns2, c2, ns3, c2), 2);
    r := r || pg_temp.run_check('o''quvchi: bir o''quvchi ikki sinfda bo''la olmaydi', null, null,
      format('insert into public.class_students (class_id, student_id) values (%L, %L)', c1, ns2), -1);
    r := r || pg_temp.run_check('ro''yxat: t1 faqat o''z sinfi o''quvchilarini ko''radi (s1, s3, yangi)', 'authenticated', t1,
      $q$select (public.list_students() ->> 'total')::int$q$, 3);
    r := r || pg_temp.run_check('ro''yxat: qidiruv login bo''yicha', 'authenticated', t1,
      $q$select (public.list_students('NEW.ONE') ->> 'total')::int$q$, 1);
    r := r || pg_temp.run_check('ro''yxat: t2 orgA o''quvchisi s1''ni ko''rmaydi', 'authenticated', t2,
      $q$select (public.list_students('student.1') ->> 'total')::int$q$, 0);
    r := r || pg_temp.run_check('ro''yxat: tB boshqa tashkilot o''quvchisini ko''rmaydi', 'authenticated', tB,
      $q$select (public.list_students('new.one') ->> 'total')::int$q$, 0);
    r := r || pg_temp.run_check('ro''yxat: sahifalash limit bilan', 'authenticated', t2,
      $q$select jsonb_array_length(public.list_students(null, null, 'all', 1, 0) -> 'rows')$q$, 1);
    r := r || pg_temp.run_check('ro''yxat: sinflar — t1 bitta, admin ikkita', 'authenticated', t1,
      $q$select (public.list_classes() ->> 'total')::int$q$, 1);
    r := r || pg_temp.run_check('ro''yxat: admin barcha sinflarni ko''radi', 'authenticated', adminA,
      $q$select (public.list_classes() ->> 'total')::int$q$, 2);
    r := r || pg_temp.run_check('tahrir: t1 o''quvchini o''zi rahbar bo''lmagan sinfga o''tkaza olmaydi', 'service_role', null,
      format('select public.update_student(%L, %L, %L, %L, %L)', t1, ns1, 'Ali', 'Valiyev', c2), -1);
    r := r || pg_temp.run_check('tahrir: t1 boshqa sinf o''quvchisini tahrirlay olmaydi', 'service_role', null,
      format('select public.update_student(%L, %L, %L, %L, %L)', t1, ns2, 'X', 'Y', c2), -1);
    r := r || pg_temp.run_check('tahrir: admin sinfni o''zgartiradi', 'service_role', null,
      format($q$select count(*) from public.update_student(%L, %L, 'Ali', 'Karimov', %L) x
         where x -> 'before' ->> 'classId' = %L$q$, adminA, ns1, c2, c1), 1);
    r := r || pg_temp.run_check('tahrir: endi t1 uni ko''rmaydi, t2 ko''radi', 'authenticated', t2,
      $q$select (public.list_students('new.one') ->> 'total')::int$q$, 1);
    r := r || pg_temp.run_check('tahrir: full_name yangilandi', null, null,
      format($q$select count(*) from public.profiles where id = %L and full_name = 'Karimov Ali'$q$, ns1), 1);
    r := r || pg_temp.run_check('holat: t1 boshqa sinf o''quvchisini faolsizlantira olmaydi', 'service_role', null,
      format('select public.set_student_active(%L, %L, false)', t1, ns1), -1);
    r := r || pg_temp.run_check('holat: t2 faolsizlantiradi', 'service_role', null,
      format('select public.set_student_active(%L, %L, false)::int', t2, ns1), 1);
    r := r || pg_temp.run_check('holat: profil va a''zolik nofaol', null, null,
      format($q$select count(*) from public.profiles p join public.organization_members m on m.user_id = p.id
         where p.id = %L and not p.is_active and not m.is_active$q$, ns1), 1);
    r := r || pg_temp.run_check('holat: takroriy chaqiruv o''zgarish qilmaydi (idempotent)', 'service_role', null,
      format('select public.set_student_active(%L, %L, false)::int', t2, ns1), 0);
    r := r || pg_temp.run_check('ro''yxat: "nofaol" filtri', 'authenticated', t2,
      $q$select (public.list_students(null, null, 'inactive') ->> 'total')::int$q$, 1);
    r := r || pg_temp.run_check('o''chirish: t1 boshqa sinf o''quvchisini o''chira olmaydi', 'service_role', null,
      format('select public.soft_delete_student(%L, %L)', t1, ns1), -1);
    r := r || pg_temp.run_check('o''chirish: t2 soft delete qiladi', 'service_role', null,
      format('select public.soft_delete_student(%L, %L)::int', t2, ns1), 1);
    r := r || pg_temp.run_check('o''chirish: takroriy so''rov xatosiz, o''zgarishsiz (idempotent)', 'service_role', null,
      format('select public.soft_delete_student(%L, %L)::int', t2, ns1), 0);
    r := r || pg_temp.run_check('o''chirish: ro''yxatda ko''rinmaydi', 'authenticated', t2,
      $q$select (public.list_students('new.one') ->> 'total')::int$q$, 0);
    r := r || pg_temp.run_check('o''chirish: dashboard o''quvchilar sonida yo''q (t2: s2 + 2 import)', 'authenticated', t2,
      $q$select (public.dashboard_teacher() -> 'stats' ->> 'students')::int$q$, 3);
    r := r || pg_temp.run_check('o''chirish: login band bo''lib qoladi', 'service_role', null,
      $q$select cardinality(public.taken_logins((select organization_id from public.profiles where login = 'new.one'), array['NEW.ONE', 'bosh.login']))$q$, 1);
    r := r || pg_temp.run_check('o''chirish: tahrirlab bo''lmaydi', 'service_role', null,
      format('select public.update_student(%L, %L, %L, %L, %L)', adminA, ns1, 'A', 'B', c2), -1);
    r := r || pg_temp.run_check('login: authenticated band loginlarni so''ray olmaydi', 'authenticated', t1,
      format($q$select public.taken_logins(%L, array['student.1'])$q$, orgA), -1);
    r := r || pg_temp.run_check('sinf: boshqa tashkilot o''qituvchisi rahbar bo''la olmaydi', 'authenticated', adminA,
      format($q$insert into public.classes (organization_id, name, academic_year, teacher_id) values (%L, '10-A', '2026-2027', %L)$q$, orgA, tB), -1);
    r := r || pg_temp.run_check('sinf: o''quvchi sinf rahbari bo''la olmaydi', 'authenticated', adminA,
      format($q$insert into public.classes (organization_id, name, academic_year, teacher_id) values (%L, '10-A', '2026-2027', %L)$q$, orgA, s1), -1);
    r := r || pg_temp.run_check('sinf: admin to''g''ri rahbar bilan yaratadi', 'authenticated', adminA,
      format($q$insert into public.classes (organization_id, name, academic_year, teacher_id) values (%L, '10-A', '2026-2027', %L)$q$, orgA, t1), -2);
    r := r || pg_temp.run_check('sinf: bir yilda bir xil nom takrorlanmaydi (katta-kichik harf)', 'authenticated', adminA,
      format($q$insert into public.classes (organization_id, name, academic_year) values (%L, '10-a', '2026-2027')$q$, orgA), -1);
    r := r || pg_temp.run_check('sinf: o''qituvchi sinf yarata olmaydi', 'authenticated', t1,
      format($q$insert into public.classes (organization_id, name, academic_year) values (%L, '11-A', '2026-2027')$q$, orgA), -1);
    r := r || pg_temp.run_check('sinf: tashkilotini o''zgartirib bo''lmaydi', null, null,
      format('update public.classes set organization_id = %L where id = %L', orgB, c1), -1);
    r := r || pg_temp.run_check('sinf o''chirish: o''qituvchi o''chira olmaydi', 'service_role', null,
      format('select public.soft_delete_class(%L, %L)', t1, c1), -1);
    r := r || pg_temp.run_check('sinf o''chirish: o''quvchisi bor sinfni o''chirib bo''lmaydi', 'service_role', null,
      format('select public.soft_delete_class(%L, %L)', adminA, c1), -1);
    r := r || pg_temp.run_check('sinf o''chirish: boshqa tashkilot admini o''chira olmaydi', 'service_role', null,
      format($q$select public.soft_delete_class(%L, (select id from public.classes where name = '10-A' and organization_id = %L))$q$, tB, orgA), -1);
    r := r || pg_temp.run_check('sinf o''chirish: admin bo''sh sinfni o''chiradi', 'service_role', null,
      format($q$select public.soft_delete_class(%L, (select id from public.classes where name = '10-A' and organization_id = %L))::int$q$, adminA, orgA), 1);
    r := r || pg_temp.run_check('sinf o''chirish: takroriy so''rov — o''zgarishsiz (idempotent)', 'service_role', null,
      format($q$select public.soft_delete_class(%L, (select id from public.classes where name = '10-A' and organization_id = %L))::int$q$, adminA, orgA), 0);
    r := r || pg_temp.run_check('sinf o''chirish: o''chirilgan nom qayta ishlatiladi', 'authenticated', adminA,
      format($q$insert into public.classes (organization_id, name, academic_year) values (%L, '10-A', '2026-2027')$q$, orgA), -2);
    r := r || pg_temp.run_check('sinf o''chirish: o''chirilgan sinfga o''quvchi qo''shib bo''lmaydi', 'service_role', null,
      format($q$select public.create_students(%L, %L, jsonb_build_array(jsonb_build_object('user_id', %L, 'login', 'x.del', 'first_name', 'A', 'last_name', 'B',
        'class_id', (select id from public.classes where name = '10-A' and organization_id = %L and deleted_at is not null))))$q$,
        adminA, orgA, ns4, orgA), -1);

    ------------------------------------------------------------------
    -- 12. Test banki va import (5-bosqich)
    ------------------------------------------------------------------
    r := r || pg_temp.run_check('hash: SQL va ilova (TypeScript) bir xil natija beradi', null, null,
      format('select (private.question_text_hash(%L) = %L)::int', 'Oʻzbekiston  POYTAXTI' || chr(160) || 'nima?', 'f631a02f666b549e944be098971a37c39e72bdcce4be2b7a69ebb6ceb831da74'), 1);
    r := r || pg_temp.run_check('bucket: question-imports yopiq (public emas), 10 MB', null, null,
      $q$select count(*) from storage.buckets where id = 'question-imports' and not public and file_size_limit = 10485760$q$, 1);
    r := r || pg_temp.run_check('savol: t1 o''z bankiga save_question bilan yaratadi', 'authenticated', t1,
      format($q$select count(*) from (select public.save_question(%L,
        '{"text":"Kvadratning nechta tomoni bor?","type":"mcq","options":["3","4","5"],"correct":1,"topic":"Geometriya","difficulty":"easy","points":2}')) x$q$, b1), 1);
    r := r || pg_temp.run_check('savol: variantlar (3) va to''g''ri kalit (B) bitta tranzaksiyada yozilgan', null, null,
      $q$select count(*) from public.questions q
         join public.question_answer_keys k on k.question_id = q.id
         join public.question_options o on o.id = k.correct_option_id
        where q.text = 'Kvadratning nechta tomoni bor?' and o.position = 2 and o.text = '4'
          and (select count(*) from public.question_options where question_id = q.id) = 3$q$, 1);
    r := r || pg_temp.run_check('savol: bir xil matn (harf/bo''sh joy farqi bilan) bankda takrorlanmaydi', 'authenticated', t1,
      format($q$select public.save_question(%L,
        '{"text":"  kvadratning  NECHTA tomoni bor?","type":"mcq","options":["a","b"],"correct":0}')$q$, b1), -1);
    r := r || pg_temp.run_check('savol: t1 boshqa o''qituvchi bankiga yoza olmaydi', 'authenticated', t1,
      format($q$select public.save_question(%L, '{"text":"hack","type":"mcq","options":["a","b"],"correct":0}')$q$, b2), -1);
    r := r || pg_temp.run_check('savol: o''quvchi yoza olmaydi', 'authenticated', s1,
      format($q$select public.save_question(%L, '{"text":"hack","type":"mcq","options":["a","b"],"correct":0}')$q$, b1), -1);
    r := r || pg_temp.run_check('savol: bitta variant — rad etiladi', 'authenticated', t1,
      format($q$select public.save_question(%L, '{"text":"Bir variant","type":"mcq","options":["a"],"correct":0}')$q$, b1), -1);
    r := r || pg_temp.run_check('savol: to''g''ri javob variantlardan tashqarida — rad etiladi', 'authenticated', t1,
      format($q$select public.save_question(%L, '{"text":"Chegaradan","type":"mcq","options":["a","b"],"correct":2}')$q$, b1), -1);
    r := r || pg_temp.run_check('savol: T/F da 3 variant — rad etiladi', 'authenticated', t1,
      format($q$select public.save_question(%L, '{"text":"TF","type":"true_false","options":["a","b","c"],"correct":0}')$q$, b1), -1);
    r := r || pg_temp.run_check('savol: imtihonda ishlatilgan savolning variantini o''zgartirib bo''lmaydi', 'authenticated', t1,
      format($q$select public.save_question(%L, '{"text":"2+2=?","type":"mcq","options":["4","6"],"correct":0}', %L)$q$, b1, q1), -1);
    r := r || pg_temp.run_check('savol: imtihonda ishlatilgan savolning mavzusini o''zgartirish mumkin', 'authenticated', t1,
      format($q$select count(*) from (select public.save_question(%L,
        '{"text":"2+2=?","type":"mcq","options":["4","5"],"correct":0,"topic":"Qo''shish","difficulty":"hard","points":2}', %L)) x$q$, b1, q1), 1);
    r := r || pg_temp.run_check('savol: kalit o''zgarmadi (baholash buzilmaydi)', null, null,
      format('select count(*) from public.question_answer_keys where question_id = %L and correct_option_id = %L', q1, q1o1), 1);
    r := r || pg_temp.run_check('ishlatilgan: t1 t2 urinishlarini RLS tufayli ko''rmaydi', 'authenticated', t1,
      format('select count(*) from public.attempt_questions where question_id = %L', q2), 0);
    r := r || pg_temp.run_check('ishlatilgan: lekin himoya tekshiruvi baribir to''g''ri (definer)', 'authenticated', t1,
      format('select private.question_in_use(%L)::int', q2), 1);
    r := r || pg_temp.run_check('ishlatilgan: public funksiya begona savol haqida ma''lumot bermaydi', 'authenticated', t1,
      format('select public.question_in_use(%L)::int', q2), 0);
    r := r || pg_temp.run_check('ishlatilgan: o''z savoli haqida to''g''ri javob', 'authenticated', t1,
      format('select public.question_in_use(%L)::int', q1), 1);
    r := r || pg_temp.run_check('ro''yxat: t1 o''z bankida savollarni ko''radi (to''g''ri javob bilan)', 'authenticated', t1,
      format($q$select count(*) from jsonb_array_elements(public.list_questions(%L) -> 'rows') x where x ? 'correct'$q$, b1), 3);
    r := r || pg_temp.run_check('ro''yxat: t2 t1 bankini ko''rmaydi', 'authenticated', t2,
      format($q$select (public.list_questions(%L) ->> 'total')::int$q$, b1), 0);
    r := r || pg_temp.run_check('ro''yxat: qiyinlik filtri (hard)', 'authenticated', t1,
      format($q$select (public.list_questions(%L, null, null, 'hard') ->> 'total')::int$q$, b1), 1);
    -- Qidiruv: katta-kichik harf farqsiz, bo'sh joylar kesiladi, % va _ maxsus belgi emas
    r := r || pg_temp.run_check('qidiruv: katta-kichik harf farqsiz (KVADRAT)', 'authenticated', t1,
      format($q$select (public.list_questions(%L, 'KVADRAT') ->> 'total')::int$q$, b1), 1);
    r := r || pg_temp.run_check('qidiruv: chetdagi bo''sh joylar e''tiborsiz', 'authenticated', t1,
      format($q$select (public.list_questions(%L, '  savol  ') ->> 'total')::int$q$, b1), 1);
    r := r || pg_temp.run_check('qidiruv: bo''sh qidiruv — hamma savollar', 'authenticated', t1,
      format($q$select (public.list_questions(%L, '   ') ->> 'total')::int$q$, b1), 3);
    r := r || pg_temp.run_check('qidiruv: % belgisi hammasini qaytarmaydi (LIKE emas)', 'authenticated', t1,
      format($q$select (public.list_questions(%L, '%%') ->> 'total')::int$q$, b1), 0);
    r := r || pg_temp.run_check('qidiruv: t2 qidiruv orqali ham t1 savollarini ko''rmaydi', 'authenticated', t2,
      format($q$select (public.list_questions(%L, 'kvadrat') ->> 'total')::int$q$, b1), 0);
    r := r || pg_temp.run_check('ommaviy: t1 boshqa bank savollarini o''chira olmaydi', 'authenticated', t1,
      format('select public.bulk_update_questions(%L, array[%L]::uuid[], %L)', b2, q2, 'delete'), -1);
    r := r || pg_temp.run_check('ommaviy: boshqa bank savoli o''z banki orqali ham o''zgarmaydi', 'authenticated', t1,
      format('select public.bulk_update_questions(%L, array[%L]::uuid[], %L, %L)', b1, q2, 'difficulty', 'hard'), 0);
    r := r || pg_temp.run_check('ommaviy: ball noto''g''ri (0) — rad etiladi', 'authenticated', t1,
      format($q$select public.bulk_update_questions(%L, array(select id from public.questions where bank_id = %L), 'points', '0')$q$, b1, b1), -1);
    r := r || pg_temp.run_check('ommaviy: o''chirish (soft) — 1 ta', 'authenticated', t1,
      format($q$select public.bulk_update_questions(%L, array(select id from public.questions where bank_id = %L and text = 'Kvadratning nechta tomoni bor?'), 'delete')$q$, b1, b1), 1);
    r := r || pg_temp.run_check('ommaviy: o''chirilgan savol ro''yxatda yo''q, matni qayta ishlatiladi', 'authenticated', t1,
      format($q$select count(*) from (select public.save_question(%L,
        '{"text":"Kvadratning nechta tomoni bor?","type":"mcq","options":["3","4"],"correct":1}')) x$q$, b1), 1);

    -- Import: t1 ishi, 5 qator (ok, warning, error, bankda bor, buzilgan payload)
    r := r || pg_temp.run_check('import: t1 ish yaratadi (RLS)', 'authenticated', t1,
      format($q$insert into public.import_jobs (id, organization_id, bank_id, created_by, source_filename, phase, file_kind)
                values (%L, %L, %L, %L, 'savollar.txt', 'ready', 'txt')$q$, jb, orgA, b1, t1), -2);
    r := r || pg_temp.run_check('import: t1 qatorlarni yozadi', 'authenticated', t1,
      format($q$insert into public.import_job_items (job_id, row_no, severity, payload) values
        (%1$L, 1, 'ok',      '{"text":"Import 1?","type":"mcq","options":["a","b"],"correct":0,"difficulty":"easy","points":1}'),
        (%1$L, 2, 'warning', '{"text":"Import 2?","type":"true_false","options":["To''g''ri","Noto''g''ri"],"correct":1,"difficulty":"medium","points":1}'),
        (%1$L, 3, 'error',   '{"text":"Import 3?","type":"mcq","options":["a"],"correct":null}'),
        (%1$L, 4, 'ok',      '{"text":"  2+2=?  ","type":"mcq","options":["4","5"],"correct":0}'),
        (%1$L, 5, 'ok',      '{"text":"Buzilgan","type":"mcq","options":["a","b"],"correct":7}')$q$, jb), -2);
    r := r || pg_temp.run_check('import: t2 t1 ishini tasdiqlay olmaydi', 'authenticated', t2,
      format('select public.commit_import_job(%L)', jb), -1);
    r := r || pg_temp.run_check('import: o''quvchi ish/qatorlarni ko''rmaydi', 'authenticated', s1,
      format('select count(*) from public.import_job_items where job_id = %L', jb), 0);
    r := r || pg_temp.run_check('import: tasdiqlash — 2 ta yozildi, 3 tasi o''tkazib yuborildi', 'authenticated', t1,
      format($q$select ((x ->> 'imported')::int * 10 + (x ->> 'skipped')::int) from public.commit_import_job(%L) x$q$, jb), 23);
    r := r || pg_temp.run_check('import: savollar variant va kalit bilan bankda', null, null,
      $q$select count(*) from public.questions q join public.question_answer_keys k on k.question_id = q.id
         where q.text in ('Import 1?', 'Import 2?') and q.deleted_at is null$q$, 2);
    r := r || pg_temp.run_check('import: T/F turi saqlangan', null, null,
      $q$select count(*) from public.questions where text = 'Import 2?' and type = 'true_false'$q$, 1);
    r := r || pg_temp.run_check('import: qatorlar holati (imported 2, skipped 1, failed 2 — sabab bilan)', null, null,
      format($q$select count(*) filter (where status = 'imported') * 100 + count(*) filter (where status = 'skipped') * 10
                  + count(*) filter (where status = 'failed' and error is not null)
                from public.import_job_items where job_id = %L$q$, jb), 212);
    r := r || pg_temp.run_check('import: bankdagi takror sababi yozilgan', null, null,
      format($q$select count(*) from public.import_job_items where job_id = %L and row_no = 4 and error like 'Takroriy savol%%'$q$, jb), 1);
    -- Import qatorlarini o'chirish (qayta tahlil uchun) — 20261210 migratsiyasi
    r := r || pg_temp.run_check('import: tasdiqlangan import qatorlari o''chirilmaydi (tarix)', 'authenticated', t1,
      format('with d as (delete from public.import_job_items where job_id = %L returning 1) select count(*) from d', jb), 0);
    r := r || pg_temp.run_check('import: tasdiqlangan import qatorlari joyida (5 ta)', null, null,
      format('select count(*) from public.import_job_items where job_id = %L', jb), 5);
    r := r || pg_temp.run_check('import: t1 ikkinchi ish yaratadi (tayyor, tasdiqlanmagan)', 'authenticated', t1,
      format($q$insert into public.import_jobs (id, organization_id, bank_id, created_by, source_filename, phase, file_kind)
                values (%L, %L, %L, %L, 'jadval.xlsx', 'ready', 'xlsx')$q$, jb3, orgA, b1, t1), -2);
    r := r || pg_temp.run_check('import: t1 ikkinchi ishga qatorlar yozadi', 'authenticated', t1,
      format($q$insert into public.import_job_items (job_id, row_no, severity, payload) values
        (%1$L, 1, 'error', '{"text":"Jadval 1?"}'), (%1$L, 2, 'error', '{"text":"Jadval 2?"}')$q$, jb3), -2);
    r := r || pg_temp.run_check('import: o''quvchi import qatorlarini o''chira olmaydi', 'authenticated', s1,
      format('with d as (delete from public.import_job_items where job_id = %L returning 1) select count(*) from d', jb3), 0);
    r := r || pg_temp.run_check('import: t2 begona import qatorlarini o''chira olmaydi', 'authenticated', t2,
      format('with d as (delete from public.import_job_items where job_id = %L returning 1) select count(*) from d', jb3), 0);
    r := r || pg_temp.run_check('import: anon import qatorlarini o''chira olmaydi', 'anon', null,
      format('delete from public.import_job_items where job_id = %L', jb3), -1);
    r := r || pg_temp.run_check('import: t1 tasdiqlanmagan ish qatorlarini qayta yozish uchun o''chiradi', 'authenticated', t1,
      format('with d as (delete from public.import_job_items where job_id = %L returning 1) select count(*) from d', jb3), 2);
    r := r || pg_temp.run_check('import: qayta tasdiqlash (idempotent) — yangi savol qo''shilmaydi', 'authenticated', t1,
      format($q$select ((x ->> 'already')::boolean)::int from public.commit_import_job(%L) x$q$, jb), 1);
    r := r || pg_temp.run_check('import: Import 1? bankda bitta', null, null,
      $q$select count(*) from public.questions where text = 'Import 1?'$q$, 1);
    r := r || pg_temp.run_check('import: tayyor bo''lmagan ish tasdiqlanmaydi', 'authenticated', t1,
      format($q$with i as (insert into public.import_jobs (id, organization_id, bank_id, created_by, source_filename, phase)
                values (%L, %L, %L, %L, 'scan.pdf', 'ocr_required') returning id)
                select public.commit_import_job((select id from i))$q$, jb2, orgA, b1, t1), -1);
    r := r || pg_temp.run_check('import: anon tasdiqlay olmaydi', 'anon', null,
      format('select public.commit_import_job(%L)', jb), -1);

    r := r || pg_temp.run_check('fan: o''qituvchi fan yaratadi, takror chaqiruv o''sha fanni qaytaradi', 'authenticated', t1,
      format($q$select (public.ensure_subject(%L, 'Kimyo') = public.ensure_subject(%L, '  kimyo '))::int$q$, orgA, orgA), 1);
    r := r || pg_temp.run_check('fan: o''quvchi fan yarata olmaydi', 'authenticated', s1,
      format($q$select public.ensure_subject(%L, 'Hack')$q$, orgA), -1);
    r := r || pg_temp.run_check('fan: boshqa tashkilotga fan qo''sha olmaydi', 'authenticated', t1,
      format($q$select public.ensure_subject(%L, 'Hack')$q$, orgB), -1);

    r := r || pg_temp.run_check('bank: t2 t1 bankini o''chira olmaydi', 'authenticated', t2,
      format('select public.soft_delete_bank(%L)', b1), -1);
    r := r || pg_temp.run_check('bank: imtihonda ishlatilgan bank o''chirilmaydi', 'authenticated', t1,
      format('select public.soft_delete_bank(%L)', b1), -1);
    r := r || pg_temp.run_check('bank: t1 yangi bank yaratadi', 'authenticated', t1,
      format($q$insert into public.question_banks (id, organization_id, owner_id, title) values (%L, %L, %L, 'Bo''sh bank')$q$, b3, orgA, t1), -2);
    r := r || pg_temp.run_check('bank: bo''sh bank o''chiriladi', 'authenticated', t1,
      format('select public.soft_delete_bank(%L)::int', b3), 1);
    r := r || pg_temp.run_check('bank: takroriy o''chirish — o''zgarishsiz (idempotent)', 'authenticated', t1,
      format('select public.soft_delete_bank(%L)::int', b3), 0);
    r := r || pg_temp.run_check('bank: o''chirilgan bank ro''yxatda yo''q', 'authenticated', t1,
      $q$select (public.list_banks() ->> 'total')::int$q$, 1);
    r := r || pg_temp.run_check('bank qidiruvi: nom bo''yicha, harf farqsiz (bank t1)', 'authenticated', t1,
      $q$select (public.list_banks('bank t1') ->> 'total')::int$q$, 1);
    r := r || pg_temp.run_check('bank qidiruvi: fan nomi bo''yicha (informatika)', 'authenticated', t1,
      $q$select (public.list_banks('INFORMATIKA') ->> 'total')::int$q$, 1);
    r := r || pg_temp.run_check('bank qidiruvi: begona bank qidiruvda chiqmaydi (bank t2)', 'authenticated', t1,
      $q$select (public.list_banks('bank t2') ->> 'total')::int$q$, 0);
    r := r || pg_temp.run_check('import partiyasi: authenticated o''qiy olmaydi', 'authenticated', adminA,
      'select count(*) from public.student_import_batches', -1);
    r := r || pg_temp.run_check('import partiyasi: bir xil kalit ikkinchi marta yozilmaydi', 'service_role', null,
      format($q$insert into public.student_import_batches (id, organization_id, created_by, total)
         values (%L, %L, %L, 2), (%L, %L, %L, 2)$q$, ns4, orgA, t1, ns4, orgA, t1), -1);

    raise exception using errcode = 'P0001', message = 'ROLLBACK_FIXTURES';
  exception
    when raise_exception then
      if sqlerrm <> 'ROLLBACK_FIXTURES' then raise; end if;
  end;

  insert into rls_results (n, test, ok, detail)
  select ord, x ->> 'test', (x ->> 'ok')::boolean, x ->> 'detail'
  from unnest(r) with ordinality as t(x, ord);
end
$test$;

select '== JAMI ==' as test,
       format('%s / %s o''tdi', count(*) filter (where ok), count(*)) as natija,
       case when bool_and(ok) then '✅ HAMMASI YASHIL' else '❌ XATO BOR' end as izoh,
       0 as tartib, 0 as n
from rls_results
union all
select format('%s. %s', n, test),
       case when ok then '✅ PASS' else '❌ FAIL' end,
       detail,
       case when ok then 2 else 1 end,
       n
from rls_results
order by tartib, n;
