# Yuk testi: 100 o'quvchi bir vaqtda javob saqlaydi

10-bosqich, 4-band. Maqsad — imtihon paytidagi eng og'ir holatni tekshirish: butun sinf (yoki bir
necha sinf) bir lahzada javob bosadi. Talab: **xato yo'q, javob yo'qolmaydi, takror yozilmaydi**.

## Qanday ishga tushiriladi

```bash
npm run test:load                      # to'liq yo'l: HTTP → Next.js (production) → Supabase
LOAD_TARGET=db npm run test:load       # Next.js'siz, to'g'ridan-to'g'ri Supabase (qatlamni ajratish)
LOAD_STUDENTS=50 LOAD_ANSWERS=5 npm run test:load        # hajmni o'zgartirish
LOAD_BASE_URL=https://<sayt>.vercel.app npm run test:load  # tayyor serverga qarshi
```

`npm run test:load` avval ilovani production rejimda yig'adi (`next build`) va 3100-portda ishga
tushiradi — dev rejimdagi kompilyatsiya natijani buzmasin. Test fayli: `load/answers.load.ts`,
sozlama: `playwright.load.config.ts`. Hisobot: `test-results/load-report-<rejim>.md` va `.json`.

## Ssenariy

1. **Tayyorlov (o'lchanmaydi).** Alohida E2E tashkiloti, o'qituvchi, 100 o'quvchi (bitta sinf),
   10 savollik faol imtihon. Har o'quvchi tizimga kiradi va imtihonni boshlaydi. Supabase Auth parol
   bilan kirishni IP bo'yicha cheklaydi (5 daqiqada 150 ta) — limitga yetilsa test kutib davom etadi.
2. **O'lchov.** 100 o'quvchi bir lahzada boshlaydi; har biri 10 savolga ketma-ket javob beradi
   (real o'quvchi kabi: javob saqlangach keyingisi), so'ng oxirgi javobni **aynan shu idempotency
   kaliti** bilan qayta yuboradi.
3. **Tekshiruv (service role bilan bazadan).** Xatolar 0; bazada aynan 100 × 10 = 1000 ta javob; har
   javob o'quvchi oxirgi yuborgan variantga teng; 100 ta takrorning hammasi `duplicate` (bazada
   o'zgarish yo'q — 6-qoida, takrorga chidamlilik).
4. **Tozalash.** Test tashkiloti va barcha hisoblar o'chiriladi (`deleteE2EOrg`). Test uzilib qolsa,
   keyingi E2E ishga tushirishda qoldiqlar avtomatik tozalanadi (`e2e-<hex>` naqshi).

`app` rejimida har javob haqiqiy yo'ldan o'tadi: `POST /api/attempts/<id>/answers` → middleware
(sessiya) → `defineAction` (sessiya → rol → Zod → `save_answer` → audit yozuvi) → Postgres.

## Natijalar

### Ma'lumotlar bazasi qatlami (mahalliy PostgreSQL 16, 2 yadro)

`save_answer` funksiyasi 100 ta parallel ulanishdan chaqirildi (har ulanish — alohida o'quvchi,
o'z JWT'si bilan, har javob alohida tranzaksiya):

| Ko'rsatkich               | Qiymat          |
| ------------------------- | --------------- |
| So'rovlar                 | 1000 (100 × 10) |
| Umumiy vaqt               | 1,9 s           |
| Xatolar / deadlock        | 0 / 0           |
| Bazada javoblar           | 1000 / 1000     |
| Bitta saqlash: mediana    | 5 ms            |
| Bitta saqlash: p95 / p99  | 27 ms / 74 ms   |
| Bitta saqlash: eng sekini | 125 ms          |

Xulosa: bazadagi mantiq parallel yozuvlarda to'g'ri ishlaydi (har o'quvchi o'z urinishi qatorini
qulflaydi, o'quvchilar bir-birini kutmaydi).

### To'liq yo'l (Next.js production + Supabase Frankfurt)

2026-12-26, `npm run test:load`: ilova maktab kompyuterida (Windows, Wi-Fi) production rejimda, baza
Supabase (Frankfurt). 100 o'quvchi bir vaqtda, har biri 10 javob + 1 takror:

| Ko'rsatkich              | Qiymat                         |
| ------------------------ | ------------------------------ |
| So'rovlar                | 1100 (1000 javob + 100 takror) |
| Umumiy vaqt              | 39,2 s                         |
| O'tkazuvchanlik          | 25,5 javob/s                   |
| Xatolar                  | **0**                          |
| Bazada javoblar          | **1000 / 1000**                |
| Noto'g'ri saqlangan      | **0**                          |
| Takror → `duplicate`     | **100 / 100**                  |
| Bitta saqlash: min       | 2,7 s                          |
| Bitta saqlash: mediana   | 2,9 s                          |
| Bitta saqlash: p90 / p95 | 4,3 s / 5,1 s                  |
| Bitta saqlash: p99 / max | 6,1 s / 7,3 s                  |

**Xulosa.** To'g'rilik talabi to'liq bajarildi: 100 o'quvchi bir vaqtda yozganda ham birorta javob
yo'qolmadi, almashmadi yoki takror yozilmadi. Kechikish esa deyarli butunlay tarmoqqa bog'liq: eng
tez so'rov ham 2,7 s — bu yuk emas, har javobda serverdan Frankfurtga bir necha ketma-ket so'rov
(sessiya tekshiruvi, rol, `save_answer`, audit yozuvi) borishi va har biri maktab internetidan
Yevropagacha borib kelishi. Mahalliy bazada xuddi shu ish 5 ms (yuqorida). Production'da server
(Vercel, `fra1`) va baza bir mintaqada bo'ladi, bu kechikishlar millisekundlarga tushadi.

O'quvchi buni sezmaydi: imtihon oynasi javobni darhol ekranda belgilaydi va fonda navbat bilan
yuboradi (offline'da ham saqlanadi), shuning uchun keyingi savolga o'tish kechikishni kutmaydi.
Deploy'dan keyin test Vercel'dagi saytga qarshi takrorlanadi: `LOAD_BASE_URL=https://... npm run test:load`.

## Cheklovlar

- Test tizimga kirish va imtihonni boshlashni o'lchamaydi (ular imtihon boshida bir marta bo'ladi,
  Supabase Auth limitlari bilan cheklangan) — faqat imtihon davomidagi asosiy yukni, javob saqlashni.
- Heartbeat (20–30 s da bir) alohida o'lchanmaydi; uning bazadagi ishi javob saqlashdan yengilroq.
