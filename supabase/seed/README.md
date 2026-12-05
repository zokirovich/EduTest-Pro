# supabase/seed

`seed.sql` — **faqat demo va ishlab chiqish uchun** ma'lumotlar:

- Tashkilot "Demo maktab", 1 o'qituvchi (`demo.teacher`), 2 sinf (9-A, 9-B), 20 o'quvchi
  (`student01` … `student20`), "Informatika asoslari (demo)" banki — 12 savol.
- Hamma demo foydalanuvchining paroli: `Demo2026!` (birinchi kirishda almashtirish majburiy).
- Idempotent: qayta ishga tushirilsa hech narsa ikki marta qo'shilmaydi.

⚠ **Production bazada ishlatmang.** Haqiqiy admin va foydalanuvchilar keyingi bosqichdagi
xavfsiz yaratish oqimi orqali qo'shiladi (parol tasodifiy, birinchi kirishda almashtiriladi).

Ishga tushirish: Supabase Dashboard → SQL Editor → `seed.sql` mazmunini qo'yib → **Run**.
