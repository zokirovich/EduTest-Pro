# supabase/seed

Bu papkada **soxta (mock) ma'lumot saqlanmaydi**.

- Birinchi admin foydalanuvchi 1-bosqichda qo'shiladigan xavfsiz skript orqali yaratiladi
  (parol tasodifiy generatsiya qilinadi va birinchi kirishda almashtirish majburiy).
- Lokal testlar uchun kerakli ma'lumotlar `supabase/tests/` ichida, har bir test
  tranzaksiyasi ichida yaratiladi va `rollback` bilan o'chiriladi.
