# Ishlatish va monitoring

10-bosqich, 6-band: ilova ishlayotganini kuzatish, xatolarni topish va production'ga tayyorlash.

## Health-check: `GET /api/health`

Monitoring xizmatlari (UptimeRobot, Better Stack, Vercel) shu manzilni har 1–5 daqiqada so'raydi.
`200` — ishlayapti, `503` — Supabase Auth yoki baza javob bermayapti. Javob keshlanmaydi va maxfiy
ma'lumot qaytarmaydi (kalit, URL, foydalanuvchi ma'lumoti yo'q).

```json
{
  "status": "ok",
  "env": "ok",
  "supabase": "ok",
  "database": "ok",
  "supabaseLatencyMs": 84,
  "rateLimit": "redis",
  "errorTracking": "sentry",
  "warnings": [],
  "version": "2dcbc0e",
  "checkedAt": "2026-12-27T10:00:00.000Z"
}
```

| Maydon          | Ma'nosi                                                               |
| --------------- | --------------------------------------------------------------------- |
| `supabase`      | Supabase Auth javob beradimi (`ok` / `unreachable`)                   |
| `database`      | Postgres javob beradimi                                               |
| `rateLimit`     | `redis` (Upstash, barcha server nusxalari uchun umumiy) yoki `memory` |
| `errorTracking` | `sentry` — `SENTRY_DSN` sozlangan; `off` — xatolar faqat logda        |
| `warnings`      | faqat production'da: tuzatish kerak bo'lgan sozlamalar (quyida)       |
| `version`       | Vercel'dagi commit (lokal: `dev`)                                     |

Ogohlantirishlar (status 200 qoladi, lekin e'tibor bering):

| Kod                 | Sabab va yechim                                                                                                                                     |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rate_limit_memory` | Upstash sozlanmagan — Vercel'da so'rovlar cheklovi har server nusxasida alohida. `UPSTASH_REDIS_REST_URL` va `UPSTASH_REDIS_REST_TOKEN` ni qo'shing |
| `demo_org_present`  | Bazada ochiq parolli demo maktab (`demo-maktab`) qolgan. `supabase/seed/remove_demo.sql` ni SQL Editor'da bajaring                                  |

## Loglar

Server loglari bitta qator JSON ko'rinishida yoziladi (`lib/log.ts`) — Vercel → Project → **Logs**
bo'limida maydonlar bo'yicha qidirish mumkin (masalan `event:request.error`):

```json
{
  "ts": "2026-12-27T10:00:00.000Z",
  "level": "error",
  "event": "request.error",
  "path": "/teacher/results",
  "method": "GET",
  "err": { "name": "Error", "message": "...", "stack": "..." }
}
```

- Parol, token, kalit, cookie va shunga o'xshash maydonlar avtomatik `[yashirilgan]` bo'ladi.
- URL'ning query qismi (qidiruv so'zi, ism) logga yozilmaydi — faqat yo'l.
- Daraja: `LOG_LEVEL=debug|info|warn|error` (standart `info`).

Asosiy hodisalar: `request.error` (serverdagi kutilmagan xato), `client.error` (brauzerdagi xato),
`action.error` (Server Action xatosi), `auth.*`, `rate_limit.redis_failed`, `security.ip_unverified`.

## Sentry (ixtiyoriy)

Xatolar haqida darhol bilish va ularni guruhlab ko'rish uchun:

1. sentry.io'da bepul hisob → **Create Project** → platforma: **Node.js**.
2. Project Settings → **Client Keys (DSN)** → DSN'ni nusxalang (`https://...@o....ingest.sentry.io/...`).
3. Vercel → Project → Settings → **Environment Variables** → `SENTRY_DSN` = shu qiymat → Redeploy.

SDK o'rnatilmaydi: xatolar Sentry'ning HTTP API'si orqali yuboriladi (`lib/monitoring/sentry.ts`).
Yuboriladi: serverdagi kutilmagan xatolar (`instrumentation.ts` → `onRequestError`) va brauzerdagi
xatolar (xato sahifasi → `POST /api/client-errors`, daqiqada 10 tadan ko'p emas). Yuborilmaydi:
so'rov tanasi, cookie, header'lar, query string. `SENTRY_DSN` bo'sh bo'lsa — faqat log.

## Tarmoq uzilganda

Supabase javob bermasa (maktab Wi-Fi'si uzildi, shlyuz xatosi), foydalanuvchi **tizimdan
chiqarilmaydi**: middleware va sahifalar "kirmagan" bilan "aloqa yo'q" ni ajratadi
(`lib/errors/unavailable.ts`). Ekranda "Server bilan aloqa yo'q" sahifasi va **Qayta urinish**
tugmasi chiqadi; Server Action'lar "Server bilan aloqa yo'q..." xabarini qaytaradi. Imtihon oynasi
offline'da ham ishlaydi (javoblar navbatda saqlanadi). Kirishda tarmoq xatosi noto'g'ri parol deb
sanalmaydi va hisobni bloklamaydi (`lib/auth/sign-in.ts`).

## Supabase Auth limitlari (ko'p foydalanuvchi uchun SHART)

Supabase Auth kirish va token yangilash so'rovlarini **IP manzil bo'yicha** cheklaydi (standart:
5 daqiqada 150 ta, bir vaqtda 30 ta). Bizning ilovada bu so'rovlarni foydalanuvchining brauzeri emas,
**server** yuboradi — ya'ni hamma foydalanuvchi bitta (Vercel) IP hisobiga tushadi. Standart limit bilan
butun sinf imtihonni bir vaqtda boshlaganda 31-o'quvchidan boshlab kirish rad etiladi, ko'p
foydalanuvchida esa token yangilanmay hamma chiqib ketadi.

**Sozlash** (Supabase → loyiha → **Authentication → Rate Limits**):

| Maydon                               | Tavsiya (5 daqiqada) |
| ------------------------------------ | -------------------- |
| Rate limit for sign ups and sign ins | 3000                 |
| Rate limit for token refreshes       | 5000                 |

Bu xavfsiz, chunki parol terishga qarshi asosiy himoya ilovaning o'zida: har hisob va har IP
uchun 5 ta xatodan keyin 15 daqiqalik blok (`auth_throttle`, `docs/security.md` → 6-bo'lim) — u
foydalanuvchining haqiqiy IP manzilini ko'radi (`lib/http/client-ip.ts`).

Limit baribir oshsa (Supabase `429` qaytarsa), ilova: so'rovni qisqa pauza bilan qayta yuboradi;
o'tmasa "Hozir juda ko'p foydalanuvchi bir vaqtda kirmoqda... bir daqiqadan so'ng qayta urinib
ko'ring" deydi; bu urinish **noto'g'ri parol sifatida sanalmaydi** va hisobni bloklamaydi; kirgan
foydalanuvchi esa tizimdan chiqarilmaydi ("aloqa yo'q" sahifasi). Kelajakda Supabase'ning yangi
maxfiy kalitlariga (`sb_secret_...`) o'tilsa, "IP address forwarding" yoqilib limit har foydalanuvchi
IP'si bo'yicha hisoblanadi — bu limitni oshirishdan ham yaxshiroq yechim.

## Production'ga chiqishdan oldin

- [ ] `supabase/seed/remove_demo.sql` — demo maktab o'chirilgan (`/api/health` → `warnings` bo'sh).
- [ ] Supabase Auth limitlari oshirilgan (yuqoridagi jadval).
- [ ] Upstash Redis sozlangan (`rateLimit: "redis"`).
- [ ] (ixtiyoriy) `SENTRY_DSN` sozlangan (`errorTracking: "sentry"`).
- [ ] Monitoring xizmati `/api/health` ni kuzatyapti.
