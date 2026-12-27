-- =====================================================================
-- EduTest Pro — demo maktabni o'chirish (10-bosqich, 6-band)
--
-- supabase/seed/seed.sql yaratgan "demo-maktab" tashkiloti va uning BARCHA hisoblari (o'qituvchi,
-- 20 o'quvchi), sinflari, banki, imtihonlari va natijalarini o'chiradi. Demo hisoblarning paroli
-- README'da ochiq yozilgan, shuning uchun haqiqiy o'quvchilar bilan ishlatishdan oldin bajaring.
-- /api/health production'da demo maktab qolgan bo'lsa "demo_org_present" ogohlantirishini beradi.
--
-- Ishga tushirish: Supabase Dashboard → SQL Editor → shu faylni to'liq qo'yib → Run.
-- Qayta ishga tushirish xavfsiz: demo maktab bo'lmasa hech narsa o'zgarmaydi.
-- Boshqa tashkilotlarga tegmaydi: faqat slug = 'demo-maktab' va unga tegishli hisoblar.
-- =====================================================================

do $$
declare
  v_org   uuid;
  v_users integer;
begin
  select id into v_org from public.organizations where slug = 'demo-maktab';
  if v_org is null then
    raise notice 'Demo maktab topilmadi — hech narsa o''chirilmadi';
    return;
  end if;

  -- Avval imtihon va banklar (natijalar, urinishlar, savollar ular bilan birga o'chadi)
  delete from public.exams where organization_id = v_org;
  delete from public.question_banks where organization_id = v_org;

  -- Demo hisoblar: faqat shu tashkilot profili bor VA demo email naqshidagi foydalanuvchilar
  with demo as (
    select p.id
      from public.profiles p
      join auth.users u on u.id = p.id
     where p.organization_id = v_org
       and u.email like '%@demo-maktab.edutest.local'
  ), gone as (
    delete from auth.users u using demo d where u.id = d.id returning u.id
  )
  select count(*) into v_users from gone;

  delete from public.organizations where id = v_org;

  raise notice 'Demo maktab o''chirildi: % ta hisob', v_users;
end
$$;

-- Tekshiruv: hammasi 0 bo'lishi kerak
select
  (select count(*) from public.organizations where slug = 'demo-maktab')              as tashkilot,
  (select count(*) from auth.users where email like '%@demo-maktab.edutest.local')     as hisoblar,
  (select count(*) from public.profiles where login in ('demo.teacher', 'student01'))  as profillar;
