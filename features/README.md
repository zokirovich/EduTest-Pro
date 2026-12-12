# features/

Har bir biznes moduli o'z papkasida. Bir modul boshqasining ichki fayllarini import qilmaydi —
faqat uning `index.ts` (ochiq API) orqali.

```
features/<modul>/
  components/   UI (server yoki "use client")
  server/       faqat serverda: so'rovlar, service role, biznes logika ("server-only")
  actions.ts    "use server" — defineAction(...) bilan o'ralgan Server Action'lar
  schemas.ts    Zod sxemalar (mijoz formasi va server bir xil sxemani ishlatadi)
  index.ts      modulning ochiq API'si
```

| Modul            | Vazifa                                                   | Bosqich |
| ---------------- | -------------------------------------------------------- | ------- |
| `audit`          | Audit jurnaliga yozish (`writeAuditLog`)                 | 0 ✅    |
| `auth`           | Kirish, chiqish, parol almashtirish, rollar              | 2 ✅    |
| `users`          | Admin: o'qituvchi/o'quvchilarni boshqarish               | 2       |
| `classes`        | Sinflar/guruhlar, o'quvchilarni biriktirish              | 2       |
| `question-banks` | Savollar banki, mavzular, qiyinlik                       | 3       |
| `import`         | Word/Excel'dan savollarni import qilish                  | 3       |
| `exams`          | Imtihon yaratish, sozlamalar, jadval                     | 4       |
| `generator`      | Har o'quvchiga kriptografik tasodifiy variant            | 4       |
| `exam-taking`    | Imtihon oynasi, javoblarni saqlash, server deadline      | 7 ✅    |
| `grading`        | Serverda baholash, natija tahlili (`exam-taking` ichida) | 8       |
| `results`        | Natijalar, o'quvchi kabineti                             | 7       |
| `analytics`      | Statistika, grafiklar (Recharts)                         | 7       |
| `settings`       | Tizim sozlamalari                                        | 8       |
