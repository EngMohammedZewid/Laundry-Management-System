# دليل تنزيل النظام على لاب العميل (Windows)

الدليل ده بيشرح إزاي تنقل النسخة الحالية من لابك وتشغّلها على لاب العميل للتجربة،
وإزاي تحدّثها بعد كده لما تعمل تعديلات جديدة عندك.

> **محتاج:** فلاشة، ونت على لاب العميل وقت التنزيل بس (لتحميل البرامج والمكتبات)، وحوالي ساعة.

---

## الجزء الأول: على لابك (تجهيز النسخة)

### 1) اتأكد إن كل الشغل في `main`
كل التعديلات لازم تكون اتعملها merge في `main`، وبعدين في فولدر المشروع الأساسي:

```powershell
git checkout main
git pull
```

### 2) اعمل ملف zip من النسخة
من فولدر المشروع الأساسي:

```powershell
git archive --format=zip -o "$HOME\Desktop\laundry-system.zip" main
```

الملف ده فيه الكود بس: **من غير** كلمات سر، ومن غير `node_modules`، ومن غير `.git`.
انسخ `laundry-system.zip` على الفلاشة.

### 3) (اختياري) نزّل البرامج على الفلاشة
لو نت العميل ضعيف، نزّل الاتنين دول عندك وحطهم على الفلاشة:
- **Node.js LTS** (Windows Installer `.msi`، 64-bit) من موقع nodejs.org
- **PostgreSQL 18** (Windows x86-64) من موقع postgresql.org ← Download ← Windows

---

## الجزء التاني: على لاب العميل (التنزيل لأول مرة)

### 1) نزّل Node.js
- شغّل ملف الـ `.msi` وكمّل بالإعدادات الافتراضية.
- افتح **PowerShell جديد** واتأكد:

```powershell
node -v
```

لازم يطلع رقم زي `v24.x` أو `v22.x`.

### 2) نزّل PostgreSQL
- شغّل الـ installer وكمّل بالإعدادات الافتراضية (البورت `5432`).
- لما يطلب **password لـ `postgres`**: اختار كلمة سر قوية، **حروف وأرقام بس** (من غير `@ # / : ?`)
  عشان متعملش مشاكل في رابط الاتصال. **اكتبها في مكان آمن**، هتحتاجها.
- في الآخر شيل علامة **Stack Builder** (مش محتاجينه).

### 3) اعمل قاعدة البيانات
هيسألك على كلمة سر `postgres` اللي اخترتها:

```powershell
& "C:\Program Files\PostgreSQL\18\bin\createdb.exe" -U postgres laundry_db
```

لو مفيش رسالة خطأ يبقى تمام.

### 4) فك الضغط
فك `laundry-system.zip` في `C:\LaundrySystem`، وبعدين:

```powershell
cd C:\LaundrySystem
```

**كل الأوامر الجاية بتتنفذ من الفولدر ده.**

### 5) اعمل ملف الإعدادات `.env.local`
أولاً اعمل سر تسجيل الدخول (هيطبع سطر طويل، انسخه):

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

بعدين افتح ملف جديد:

```powershell
notepad .env.local
```

(لو سألك "Create new file?" دوس Yes) واكتب فيه السطرين دول، مع تبديل الكلام الكابيتال:

```
DATABASE_URL=postgresql://postgres:PASSWORD_HERE@localhost:5432/laundry_db
JWT_SECRET=PASTE_THE_LONG_LINE_HERE
```

احفظ واقفل. **الملف ده سري:** متبعتوش لحد ومتحطوش على GitHub.

### 6) نزّل المكتبات (محتاج نت)

```powershell
npm ci
```

### 7) اعمل الجداول
اكتب كلمة سر `postgres` مكان `PASSWORD_HERE`:

```powershell
npx drizzle-kit push --dialect=postgresql --schema=./src/db/schema.ts --url="postgresql://postgres:PASSWORD_HERE@localhost:5432/laundry_db"
```

لازم يطلع في الآخر `[✓] Changes applied`.

### 8) حط البيانات الأولية (محتاج نت أول مرة)

```powershell
npx -y tsx src/db/seed.ts
```

ده بيعمل 3 مستخدمين (`admin`، `manager`، `cashier`) وخدمات وأصناف وأسعار وعملاء تجريبيين.
العملاء والعمال التجريبيين تقدر تمسحهم أو توقفهم من البرنامج بعد كده.

### 9) غيّر كلمات السر الافتراضية (مهم جداً)
كلمات السر اللي الـ seed بيعملها معروفة (`admin123`...). غيّرها كلها:

```powershell
node scripts/set-password.mjs admin
```

```powershell
node scripts/set-password.mjs manager
```

```powershell
node scripts/set-password.mjs cashier
```

كل أمر هيطلب كلمة السر الجديدة مرتين (8 حروف على الأقل)، ومش هتظهر وإنت بتكتبها.

### 10) جهّز نسخة التشغيل

```powershell
npm run build
```

بياخد دقيقة أو اتنين. لو ظهرت رسالة `Failed to ensure order columns` وفي الآخر اكتمل، يبقى
كلمة السر في `.env.local` غلط: صلّحها وأعد الأمر.

### 11) شغّل البرنامج
دبل كليك على **`scripts\start-windows.bat`**، هيفتح شباك أسود اسمه *Laundry Management System*.
**سيبه مفتوح**، لو اتقفل البرنامج بيقف.

افتح المتصفح على: **http://localhost:3000** وادخل بـ `admin` وكلمة السر الجديدة.

---

## الجزء التالت: إعدادات مفيدة

### يشتغل لوحده مع تشغيل الجهاز
1. دوس `Win + R` واكتب `shell:startup` ← Enter.
2. اعمل **Shortcut** لملف `C:\LaundrySystem\scripts\start-windows.bat` جوه الفولدر اللي اتفتح.

### الاستخدام من جهاز تاني أو موبايل على نفس الشبكة
- أول مرة يشتغل، ويندوز هيسأل عن الـ Firewall لـ Node.js: اختار **Private networks** ← Allow.
- اعرف IP اللاب بالأمر `ipconfig` (سطر IPv4 Address، مثلاً `192.168.1.20`).
- من الجهاز التاني افتح: `http://192.168.1.20:3000`

### نسخة احتياطية من البيانات (اعملها بانتظام)

```powershell
& "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe" -U postgres -Fc -f "$HOME\Desktop\laundry-backup-$(Get-Date -Format yyyy-MM-dd).dump" laundry_db
```

انسخ ملف الـ `.dump` على فلاشة أو مكان تاني.

---

## الجزء الرابع: تحديث النسخة عند العميل (بعد تعديلات جديدة عندك)

1. **عندك:** اعمل merge للتعديلات في `main`، وبعدين `git pull` واعمل zip جديد زي الجزء الأول.
2. **عند العميل:**
   1. اعمل **نسخة احتياطية** (الأمر اللي فوق).
   2. اقفل شباك البرنامج الأسود.
   3. فك الـ zip الجديد **فوق** `C:\LaundrySystem` واختار *Replace*.
      ملف `.env.local` مش جوه الـ zip، فهيفضل زي ما هو.
   4. نفّذ:

      ```powershell
      cd C:\LaundrySystem
      ```

      ```powershell
      npm ci
      ```

      ```powershell
      npm run build
      ```

   5. شغّل `scripts\start-windows.bat` تاني.

تعديلات قاعدة البيانات الجديدة بتتطبق لوحدها أول ما البرنامج يشتغل.
**متشغّلش `seed.ts` تاني**، ده لأول مرة بس.

---

## مشاكل شائعة

| المشكلة | الحل |
|---|---|
| `node` أو `npm` مش معروف | اقفل PowerShell وافتح واحد جديد بعد تنزيل Node.js |
| `password authentication failed` | كلمة سر `postgres` غلط في `.env.local` أو في الأمر |
| `DATABASE_URL is not set` | ملف `.env.local` مش في `C:\LaundrySystem`، أو اسمه اتحفظ `.env.local.txt` (في Notepad اختار *All files*) |
| تسجيل الدخول بيرفض بخطأ سيرفر | `JWT_SECRET` ناقص أو أقصر من 32 حرف في `.env.local` |
| "محاولات دخول غلط كتير" | استنى 15 دقيقة، أو اقفل البرنامج وشغّله تاني |
| `Port 3000 is in use` | البرنامج شغّال أصلاً في شباك تاني |
| نسيت كلمة سر `admin` | `node scripts/set-password.mjs admin` |
