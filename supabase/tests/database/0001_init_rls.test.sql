-- pgTAP testlari. Ishga tushirish (Docker + Supabase CLI kerak):
--   npx supabase start
--   npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;

select plan(14);

-- Tuzilma
select has_table('public', 'profiles', 'profiles jadvali mavjud');
select has_table('public', 'audit_logs', 'audit_logs jadvali mavjud');
select has_function('public', 'auth_role', 'auth_role() funksiyasi mavjud');

-- RLS yoqilgan va majburlangan
select ok((select relrowsecurity from pg_class where oid = 'public.profiles'::regclass), 'profiles: RLS yoqilgan');
select ok((select relforcerowsecurity from pg_class where oid = 'public.profiles'::regclass), 'profiles: RLS FORCE');
select ok((select relrowsecurity from pg_class where oid = 'public.audit_logs'::regclass), 'audit_logs: RLS yoqilgan');
select ok((select relforcerowsecurity from pg_class where oid = 'public.audit_logs'::regclass), 'audit_logs: RLS FORCE');

select policies_are('public', 'profiles', array['profiles_select_own', 'profiles_select_admin'], 'profiles: faqat kutilgan policy''lar');
select policies_are('public', 'audit_logs', array['audit_logs_select_admin'], 'audit_logs: faqat kutilgan policy''lar');

-- Test foydalanuvchilar
insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@test.local',   'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b1', 'student@test.local', 'authenticated', 'authenticated');
insert into public.profiles (id, role, full_name)
values
  ('00000000-0000-0000-0000-0000000000a1', 'admin',   'Test Admin'),
  ('00000000-0000-0000-0000-0000000000b1', 'student', 'Test O''quvchi');
insert into public.audit_logs (action, status) values ('test.seed', 'success');

-- anon: hech narsa ko'rmaydi
set local role anon;
select throws_ok('select * from public.profiles', '42501', null, 'anon profiles ni o''qiy olmaydi');
reset role;

-- student: faqat o'zini ko'radi, audit_logs bo'sh
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is((select count(*)::int from public.profiles), 1, 'student faqat o''z profilini ko''radi');
select is((select count(*)::int from public.audit_logs), 0, 'student audit_logs ni ko''rmaydi');
select throws_ok(
  $$update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000b1'$$,
  '42501', null, 'student o''z rolini o''zgartira olmaydi');
reset role;

-- audit_logs o'zgarmas (hatto postgres/service role uchun ham)
select throws_ok('delete from public.audit_logs', '42501', null, 'audit_logs dan o''chirib bo''lmaydi');

select * from finish();
rollback;
