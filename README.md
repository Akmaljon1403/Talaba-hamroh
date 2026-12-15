# FJSTI Talaba Hamrohi

**Talaba Hamrohi** — Farg‘ona jamoat salomatligi tibbiyot instituti talabalari va institut jamoasi uchun Telegram orqali ma’lumot topish, yo‘riqnomalardan foydalanish va administratorlar bilan bog‘lanish imkonini beruvchi bot.

## Imkoniyatlar

- Institut, fakultetlar, kafedralar va rasmiy aloqa ma’lumotlari.
- Klinik bazalar, auditoriyalar va joylashuv ma’lumotlari.
- O‘qituvchilar, fanlar va kafedralar bo‘yicha qidiruv.
- O‘quv jarayoni kalendari va elektron kutubxona; kitoblar kurs bo‘yicha sahifalangan ro‘yxatda ko‘rsatiladi.
- Talaba xizmatlari va amaliy yo‘riqnomalar.
- Administrator rollari va ruxsatlari, super-admin boshqaruvi hamda maxfiy ma’lumotlarni saqlamaydigan audit jurnali.
- Bir nechta ma’lumot toifasi bo‘yicha parallel qidiruv.
- Javobsiz qidiruvlarni qayd etish va foydalanuvchi fikrlarini qabul qilish.
- Talaba–administrator o‘rtasida bot orqali yordam suhbati.
- Telegram ichidagi administrator paneli, statistika, kontent qo‘shish va ma’lumotlarni tahrirlash.
- PostgreSQL’da saqlanadigan, qayta ishga tushganda tiklanadigan administrator e’lonlari navbati; yetkazilish holati va xatolarni qayta urinish.
- Talaba xabarlari va administrator javoblarini avval bazada saqlab, keyin Telegram orqali yetkazadigan yordam xabarlari outbox tizimi.
- Yordam suhbati, fikr yuborish va administratorning e’lon, kitob, o‘qituvchi hamda ma’lumot tahrirlash jarayonlari uchun doimiy workflow holatlari.

Ma’lumotlarning dolzarbligi tegishli rasmiy manbalar hamda administratorlar tomonidan yangilab borilishiga bog‘liq.

## Texnologiyalar

- Node.js ES Modules (Node.js **20 yoki undan yuqori**).
- [grammY](https://grammy.dev/) Telegram Bot Framework.
- PostgreSQL, [Neon](https://neon.tech/) bilan ishlash uchun **pg** connection pool.
- [Render](https://render.com/) hosting.
- Node.js native test runner (**node --test**).

## Ishlash rejimlari

- **Render Web Service:** PORT mavjud bo‘lsa, bot Telegram webhook rejimida ishlaydi. HTTP server **/health** health-check va **/telegram-webhook** update endpointlarini taqdim etadi.
- **Mahalliy muhit:** PORT belgilanmagan bo‘lsa, bot long polling rejimida ishlaydi. Mahalliy polling ishga tushganda mavjud webhook olib tashlanadi.

Bir vaqtning o‘zida bir nechta polling nusxasini ishga tushirmang. Render deploy arxitekturasi webhook rejimidan foydalanadi.

## Mahalliy o‘rnatish

### 1. Repository'ni klonlash

~~~bash
git clone https://github.com/Akmaljon1403/Talaba-hamroh.git
cd Talaba-hamroh
~~~

### 2. Node.js va bog‘liqliklar

Node.js 20+ o‘rnating, so‘ng lockfile asosida bog‘liqliklarni o‘rnating:

~~~bash
npm ci
~~~

### 3. Muhit o‘zgaruvchilari

**.env.example** faylidan **.env** nusxa yarating va qiymatlarni kiriting:

~~~env
BOT_TOKEN=telegram_bot_token
DATABASE_URL=postgresql://user:password@host/database?sslmode=require
ADMIN_TELEGRAM_IDS=123456789,987654321
NODE_ENV=development
~~~

- **BOT_TOKEN** — @BotFather orqali olingan Telegram bot tokeni.
- **DATABASE_URL** — PostgreSQL ulanish satri.
- **ADMIN_TELEGRAM_IDS** — administratorlarning musbat Telegram ID raqamlari; vergul bilan ajratiladi. Takroriy yoki noto‘g‘ri qiymatlar startup tekshiruvidan o‘tmaydi.
- **NODE_ENV** — development yoki production.
- **PORT** — ixtiyoriy. Belgilansa, webhook HTTP server ishga tushadi; mahalliy polling uchun belgilanmaydi.

BOT_TOKEN va DATABASE_URL qiymatlarini hech qachon GitHub'ga yubormang.

### 4. Ma’lumotlar bazasi

~~~bash
npm run migrate
npm run seed
~~~

Ilova ishga tushganda ham migratsiya va seed tekshiruvlari bajariladi. Seed jarayoni dastlabki ma’lumotlarni yuklash uchun mo‘ljallangan; production bazada seed yoki migratsiya xatti-harakatini o‘zgartirishdan oldin zaxira nusxa va tiklash imkoniyatini tekshiring.

### 5. Test va ishga tushirish

~~~bash
npm test
npm start
~~~

Rivojlantirish rejimi:

~~~bash
npm run dev
~~~

## Render orqali deploy

Repository tarkibidagi **render.yaml** Render **Web Service** uchun Blueprint konfiguratsiyasini belgilaydi.

1. Render hisobingizda **New → Blueprint** orqali repository'ni ulang.
2. Blueprint konfiguratsiyasini ko‘rib chiqing.
3. Quyidagi maxfiy environment qiymatlarini Render dashboard'da kiriting:
   - **BOT_TOKEN**
   - **DATABASE_URL**
   - **ADMIN_TELEGRAM_IDS**
4. **NODE_ENV=production** qiymati konfiguratsiyada belgilanadi.
5. Deploy tugagach, Render health-check uchun **/health** endpointidan foydalanadi.

Build command: **npm ci**  
Start command: **npm start**

Render Web Service PORT taqdim etgani uchun ilova webhook rejimiga o‘tadi. RENDER_EXTERNAL_URL mavjud bo‘lmasa, TELEGRAM_WEBHOOK_BASE_URL orqali HTTPS bazaviy URL berilishi mumkin.

## Sifat nazorati

GitHub Actions workflow'i branch push va main ga yo‘naltirilgan pull requestlarda:

1. Repository'ni yuklaydi.
2. Node.js 20 muhitini sozlaydi.
3. **npm ci** bilan lockfile'dagi bog‘liqliklarni o‘rnatadi.
4. **npm audit --omit=dev --audit-level=high** orqali production bog‘liqliklaridagi yuqori va kritik xavfsizlik zaifliklarini tekshiradi.
5. JavaScript fayllarining sintaksisini tekshiradi.
6. **npm test** orqali avtomatlashtirilgan testlarni bajaradi.

Mahalliy tekshiruv uchun ham npm ci va npm test dan foydalaning.

## Loyiha strukturasi

~~~text
src/
  config/       Muhit o‘zgaruvchilari va administrator ID tekshiruvi
  db/           PostgreSQL pool, sxema, versiyalangan migratsiyalar, seed va SQL so‘rovlar
  bot/
    handlers/   Telegram buyruqlari va bo‘limlar logikasi
    keyboards/  Reply va inline klaviaturalar
    workers/    PostgreSQL asosidagi fon vazifalari
    middlewares/Autentifikatsiya va xatolarni boshqarish
    utils/      Matn, formatlash va qidiruv yordamchilari
  data/         Boshlang‘ich ma’lumotlar JSON fayllari
tests/          Avtomatlashtirilgan testlar
docs/           Texnik hujjatlar va audit
~~~

## Xavfsizlik va operatsion eslatmalar

- SQL qiymatlari parametrlar orqali uzatilishi kerak; dinamik jadval yoki ustun nomlari allowlist bilan cheklanishi lozim.
- Administrator amallari server tomonida tekshiriladi.
- Telegram HTML xabarlariga kiritiladigan foydalanuvchi va baza matnlari escape qilinishi kerak.
- Tashqi havolalar ishonchli HTTP(S) sxemalari bilan cheklanishi lozim.
- Tokenlar, parollar, connection stringlar va shaxsiy xabar matnlarini loglarga yozmang.
- Production migratsiyalaridan oldin backup/restore holatini tekshiring.
- Database, Render va Telegram webhook sozlamalarini o‘zgartirishdan oldin rollback rejasini tayyorlang.

## Hujjatlar

- [Texnik audit va takomillashtirish rejasi](docs/TECHNICAL_AUDIT.md)
- [Production release, backup va rollback yo‘riqnomasi](docs/RELEASE_RUNBOOK.md)
- [FJSTI rasmiy sayti](https://fjsti.uz)
- [Neon hujjatlari](https://neon.tech/docs)
- [grammY hujjatlari](https://grammy.dev/)
- [Render hujjatlari](https://render.com/docs)
