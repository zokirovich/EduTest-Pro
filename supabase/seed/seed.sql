-- =====================================================================
-- EduTest Pro — DEMO seed (faqat ishlab chiqish va namoyish uchun)
--
--   ⚠  PRODUCTION bazada ISHLATMANG. Bu fayl ma'lum demo parol bilan foydalanuvchilar yaratadi.
--
-- Nima yaratadi:
--   * Tashkilot: "Demo maktab" (slug: demo-maktab)
--   * 1 o'qituvchi: demo.teacher
--   * 2 sinf: 9-A, 9-B (2026-2027)
--   * 20 o'quvchi: student01 … student20 (01-10 → 9-A, 11-20 → 9-B)
--   * Fan: Informatika; bank: "Informatika asoslari (demo)" — 12 savol (mcq + true_false)
--
-- Kirish (1-bosqichdan keyin login sahifasi tayyor bo'lganda):
--   login: demo.teacher / student01 …   parol: Demo2026!   (birinchi kirishda almashtirish majburiy)
--
-- Idempotent: qayta ishga tushirilsa mavjud yozuvlar o'zgarmaydi (ID'lar deterministik).
-- Ishga tushirish: Supabase Dashboard → SQL Editor → shu faylni qo'yib Run.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

do $$
declare
  c_org_slug  constant text := 'demo-maktab';
  c_domain    constant text := 'demo-maktab.edutest.local';
  c_password  constant text := 'Demo2026!';
  c_year      constant text := '2026-2027';

  v_org       uuid := md5('edutest-demo:org')::uuid;
  v_teacher   uuid := md5('edutest-demo:teacher')::uuid;
  v_class_a   uuid := md5('edutest-demo:class:9-A')::uuid;
  v_class_b   uuid := md5('edutest-demo:class:9-B')::uuid;
  v_subject   uuid := md5('edutest-demo:subject:informatika')::uuid;
  v_bank      uuid := md5('edutest-demo:bank:informatika')::uuid;

  v_hash      text := extensions.crypt(c_password, extensions.gen_salt('bf', 10));

  v_students  text[] := array[
    'Abdullayev Azizbek', 'Karimova Madina', 'Rahimov Jasur', 'Toshmatova Nilufar',
    'Yusupov Bekzod', 'Ergasheva Sevara', 'Nazarov Sardor', 'Qodirova Dilnoza',
    'Saidov Otabek', 'Mirzayeva Zarina', 'Xolmatov Sherzod', 'Ismoilova Gulnoza',
    'Aliyev Doniyor', 'Sobirova Malika', 'Umarov Farrux', 'Normatova Shahnoza',
    'Hasanov Ulug''bek', 'Raximova Kamola', 'Jo''rayev Islom', 'Tursunova Mohira'
  ];

  -- [matn, turi, qiyinlik, mavzu, [variantlar], to'g'ri variant raqami (1 dan)]
  v_questions jsonb := $json$[
    ["Kompyuterning \"miyasi\" deb qaysi qurilmaga aytiladi?", "mcq", "easy", "Apparat ta'minoti",
      ["Protsessor (CPU)", "Monitor", "Klaviatura", "Printer"], 1],
    ["1 bayt necha bitdan iborat?", "mcq", "easy", "Axborot o'lchov birliklari",
      ["4", "8", "16", "1024"], 2],
    ["Quyidagilardan qaysi biri kiritish qurilmasi?", "mcq", "easy", "Apparat ta'minoti",
      ["Monitor", "Printer", "Sichqoncha", "Karnay"], 3],
    ["HTML nima?", "mcq", "medium", "Veb asoslari",
      ["Dasturlash tili", "Gipermatnni belgilash tili", "Ma'lumotlar bazasi", "Operatsion tizim"], 2],
    ["Quyidagilardan qaysi biri operatsion tizim?", "mcq", "easy", "Dasturiy ta'minot",
      ["Windows", "Excel", "Chrome", "Telegram"], 1],
    ["IP manzil nima uchun kerak?", "mcq", "medium", "Tarmoqlar",
      ["Tarmoqdagi qurilmani aniqlash uchun", "Fayl hajmini o'lchash uchun", "Rasmni siqish uchun", "Parolni saqlash uchun"], 1],
    ["1 KB necha baytga teng?", "mcq", "medium", "Axborot o'lchov birliklari",
      ["100", "1000", "1024", "512"], 3],
    ["RAM — doimiy xotira: kompyuter o'chsa ham undagi ma'lumot saqlanib qoladi.", "true_false", "medium", "Apparat ta'minoti",
      ["To'g'ri", "Noto'g'ri"], 2],
    ["HTTPS protokoli ma'lumotlarni shifrlangan holda uzatadi.", "true_false", "medium", "Tarmoqlar",
      ["To'g'ri", "Noto'g'ri"], 1],
    ["Algoritmning qaysi xossasi har bir buyruq bir xil va aniq tushunilishini bildiradi?", "mcq", "hard", "Algoritmlar",
      ["Diskretlik", "Aniqlik", "Ommaviylik", "Natijaviylik"], 2],
    ["Ikkilik sanoq sistemasidagi 1010 soni o'nlik sistemada nechaga teng?", "mcq", "hard", "Sanoq sistemalari",
      ["8", "10", "12", "5"], 2],
    ["Kuchli parol uchun faqat raqamlardan foydalanish kifoya.", "true_false", "easy", "Kiberxavfsizlik",
      ["To'g'ri", "Noto'g'ri"], 2]
  ]$json$::jsonb;

  v_q        jsonb;
  v_q_id     uuid;
  v_opt_id   uuid;
  v_correct  uuid;
  v_user     uuid;
  v_login    text;
  i          integer;
  j          integer;

begin
  if exists (select 1 from public.organizations where slug = c_org_slug and id <> v_org) then
    raise exception 'slug % boshqa tashkilotda band — seed to''xtatildi', c_org_slug;
  end if;

  -- Tashkilot
  insert into public.organizations (id, name, slug)
  values (v_org, 'Demo maktab', c_org_slug)
  on conflict (id) do nothing;

  -- Foydalanuvchi yaratish yordamchisi (auth.users + identities + profiles + members)
  for i in 0 .. 20 loop
    if i = 0 then
      v_user  := v_teacher;
      v_login := 'demo.teacher';
    else
      v_user  := md5('edutest-demo:student:' || i)::uuid;
      v_login := 'student' || lpad(i::text, 2, '0');
    end if;

    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, email_change, email_change_token_new, recovery_token
    ) values (
      '00000000-0000-0000-0000-000000000000', v_user, 'authenticated', 'authenticated',
      v_login || '@' || c_domain, v_hash, now(),
      jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email')),
      '{}'::jsonb, now(), now(), '', '', '', ''
    )
    on conflict (id) do nothing;

    insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (
      v_user::text, v_user,
      jsonb_build_object('sub', v_user::text, 'email', v_login || '@' || c_domain, 'email_verified', true),
      'email', null, now(), now()
    )
    on conflict (provider_id, provider) do nothing;

    insert into public.profiles (id, organization_id, login, full_name, must_change_password)
    values (
      v_user, v_org, v_login,
      case when i = 0 then 'Demo O''qituvchi' else v_students[i] end,
      true
    )
    on conflict (id) do nothing;

    insert into public.organization_members (organization_id, user_id, role)
    values (v_org, v_user, case when i = 0 then 'teacher' else 'student' end::public.user_role)
    on conflict (organization_id, user_id) do nothing;
  end loop;

  -- Fan va sinflar
  insert into public.subjects (id, organization_id, name)
  values (v_subject, v_org, 'Informatika')
  on conflict (id) do nothing;

  insert into public.classes (id, organization_id, name, grade, academic_year, teacher_id) values
    (v_class_a, v_org, '9-A', 9, c_year, v_teacher),
    (v_class_b, v_org, '9-B', 9, c_year, v_teacher)
  on conflict (id) do nothing;

  for i in 1 .. 20 loop
    insert into public.class_students (class_id, student_id)
    values (case when i <= 10 then v_class_a else v_class_b end, md5('edutest-demo:student:' || i)::uuid)
    on conflict (class_id, student_id) do nothing;
  end loop;

  -- Savollar banki
  insert into public.question_banks (id, organization_id, owner_id, subject_id, title, description)
  values (v_bank, v_org, v_teacher, v_subject, 'Informatika asoslari (demo)',
          '8–9-sinflar uchun namunaviy savollar. 9-bosqichda to''ldiriladi.')
  on conflict (id) do nothing;

  for i in 0 .. jsonb_array_length(v_questions) - 1 loop
    v_q    := v_questions -> i;
    v_q_id := md5('edutest-demo:question:' || i)::uuid;

    insert into public.questions (id, bank_id, type, difficulty, text, topic, points)
    values (
      v_q_id, v_bank, (v_q ->> 1)::public.question_type, (v_q ->> 2)::public.difficulty,
      v_q ->> 0, v_q ->> 3, 1
    )
    on conflict (id) do nothing;

    v_correct := null;
    for j in 0 .. jsonb_array_length(v_q -> 4) - 1 loop
      v_opt_id := md5('edutest-demo:option:' || i || ':' || j)::uuid;
      insert into public.question_options (id, question_id, position, text)
      values (v_opt_id, v_q_id, j + 1, v_q -> 4 ->> j)
      on conflict (id) do nothing;
      if j + 1 = (v_q ->> 5)::int then
        v_correct := v_opt_id;
      end if;
    end loop;

    insert into public.question_answer_keys (question_id, correct_option_id)
    values (v_q_id, v_correct)
    on conflict (question_id) do nothing;
  end loop;

  raise notice 'Demo seed tayyor: 1 o''qituvchi, 2 sinf, 20 o''quvchi, % savol.', jsonb_array_length(v_questions);
end
$$;

-- Tekshiruv (SQL Editor natija oynasida ko'rinadi)
select
  (select count(*) from public.organizations where slug = 'demo-maktab')                         as tashkilot,
  (select count(*) from public.organization_members m join public.organizations o on o.id = m.organization_id
     where o.slug = 'demo-maktab' and m.role = 'teacher')                                         as oqituvchi,
  (select count(*) from public.classes c join public.organizations o on o.id = c.organization_id
     where o.slug = 'demo-maktab')                                                                as sinf,
  (select count(*) from public.organization_members m join public.organizations o on o.id = m.organization_id
     where o.slug = 'demo-maktab' and m.role = 'student')                                         as oquvchi,
  (select count(*) from public.questions q join public.question_banks b on b.id = q.bank_id
     join public.organizations o on o.id = b.organization_id where o.slug = 'demo-maktab')        as savol,
  (select count(*) from public.question_answer_keys k join public.questions q on q.id = k.question_id
     join public.question_banks b on b.id = q.bank_id
     join public.organizations o on o.id = b.organization_id where o.slug = 'demo-maktab')        as javob_kaliti;
