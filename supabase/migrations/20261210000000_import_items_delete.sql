-- =====================================================================
-- 5-bosqich tuzatish: import preview qatorlarini qayta yozish huquqi
-- ---------------------------------------------------------------------
-- Fayl tahlil qilinganda (va ustun xaritasi o'zgartirilib qayta tahlil
-- qilinganda) import_job_items qatorlari o'chirilib, qaytadan yoziladi.
-- Jadvalga DELETE huquqi berilmagani uchun bu 42501
-- ("permission denied for table import_job_items") bilan yiqilardi.
--
-- Kim o'chira oladi — mavjud import_job_items_all siyosati: faqat import
-- ishining egasi (bankni boshqara oladigan o'qituvchi) yoki tashkilot admini.
-- Qo'shimcha cheklov (RESTRICTIVE): tasdiqlanayotgan yoki tasdiqlangan
-- importning qatorlari import tarixi hisoblanadi va o'chirilmaydi.
--
-- Qayta ishga tushirish xavfsiz (idempotent).
-- =====================================================================

grant delete on public.import_job_items to authenticated;

drop policy if exists import_job_items_delete_unfinished on public.import_job_items;
create policy import_job_items_delete_unfinished on public.import_job_items
  as restrictive
  for delete to authenticated
  using (
    exists (
      select 1
      from public.import_jobs j
      where j.id = import_job_items.job_id
        and j.phase not in ('committing', 'completed')
    )
  );

notify pgrst, 'reload schema';
