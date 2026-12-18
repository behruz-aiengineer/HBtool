# HBtool / OpenCode buyruqlari va diagnostikasi

Ushbu hujjat faqat ma'lumot uchun. U yozilgan vaqtda hech qanday manba kodi, konfiguratsiya, muhit o'zgaruvchisi, PowerShell profili, ma'lumotlar bazasi yoki servis o'zgartirilmadi.

## Tasdiqlash belgilari

| Belgi | Ma'nosi |
|---|---|
| `[TESTED]` | Buyruq hujjatlashtirish vaqtida yoki oldingi tekshirish sessionida bajarilib, natijasi ko'rilgan. |
| `[SYNTAX-CHECKED]` | Buyruq manba kod, `package.json` yoki `--help` chiqishi bilan solishtirilib sintaksisi tasdiqlangan, lekin bu vazifada bajarilmagan, chunki u servisni o'zgartiradi. |
| `[UNVERIFIED]` | Protsedura tavsiflangan, ammo bajarilmagan (administrator, profil, migratsiya kabi operatsiyalar). |

Muhim: portlar va PID lar vaqtinchalik qiymatlar. Hujjatdagi `28894`, `28895` va ko'rsatilgan PID lar faqat oxirgi kuzatilgan holat. Ularni doimiy deb qabul qilma.

---

## A. Loyiha haqida umumiy ma'lumot

**HBTool** — OpenCode asosidagi mahalliy fork. CLI nomi `hbtool`, ammo paket nomlari, protokol identifikatorlari va ichki API yo'llari moslik uchun `opencode` deb atalishda davom etadi. Ishlab chiqish versiyasi `local` kanalida ishlaydi (`hbtool vlocal`), o'rnatilgan OpenCode esa `2.4.2` versiyasida.

### O'rnatilgan OpenCode va ishlab chiqish HBTool farqi

| Xususiyat | O'rnatilgan OpenCode | Ishlab chiqish HBTool |
|---|---|---|
| Buyruq | `opencode` | `.\hbtool.cmd` |
| Versiya (oxirgi kuzatilgan) | `opencode v2.4.2` | `hbtool vlocal` |
| Kanal | `latest` / stabil | `local` |
| Fon servisi registratsiyasi | `C:\Users\user\.local\state\opencode\service.json` | `C:\Users\user\.local\state\opencode\service-local.json` |
| Oxirgi kuzatilgan servis URL | `http://127.0.0.1:28894` | `http://127.0.0.1:28895` |
| Ma'lumotlar bazasi | `D:\OpenCodeData\opencode.db` | `D:\OpenCodeData\hbtool-dev.db` |
| Log fayli | `C:\Users\user\.local\share\opencode\log\opencode.log` | `C:\Users\user\.local\share\opencode\log\opencode-local.log` |

### Nega bazalar ajratildi

Ilgari foydalanuvchi darajasidagi `OPENCODE_DB=D:\OpenCodeData\opencode.db` tufayli ham o'rnatilgan OpenCode, ham ishlab chiqish HBTool bitta bazaga ulanardi. Bu SQLite lock, migration va katta fayl ochilishi bilan bog'liq muammolar xavfini oshirardi. Shuning uchun `hbtool.cmd` o'z jarayonida `HBTOOL_DB` ni o'rnatadigan qilindi. Natijada ikki loyiha bir-birining bazasiga tegmaydi, lekin ularning session tarixi ham alohida bo'ladi.

### Nega `hbtool.cmd` muhim

`D:\opencode-dev\hbtool-dev\hbtool.cmd` — loyiha ichidagi ishonchli ishga tushirgich. U `setlocal` ichida faqat o'z jarayoni uchun `HBTOOL_DB` o'rnatadi va keyin quyidagini bajaradi:

```powershell
# hbtool.cmd ichida ishlab chiqish CLI ni ishga tushiradigan buyruq.
bun run --cwd "%~dp0packages\cli" src/index.ts %*
```

`packages\cli\bin\hbtool.cjs` esa o'rnatilgan paket ochuvchisi bo'lib, u `HBTOOL_DB` ni o'rnatmaydi. Shuning uchun loyiha ichida doim `.\hbtool.cmd` ishlatish kerak.

---

## B. Loyihani ochish

Ishchi katalog quyidagi barcha buyruqlar uchun: `D:\opencode-dev\hbtool-dev`.

```powershell
# Windows PowerShell 5.1 ni ochish.
powershell

# Loyiha ildiziga o'tish.
cd D:\opencode-dev\hbtool-dev

# Joriy katalog to'g'riligini tasdiqlash.
Get-Location

# Ishlab chiqish HBTool interaktiv ilovasini ochish.
.\hbtool.cmd

# O'rnatilgan OpenCode interaktiv ilovasini ochish.
opencode
```

`powershell` va ikkala ilovani ochish buyruqlari `[UNVERIFIED]` (bu hujjat vazifasida yangi interaktiv seans ochilmadi). `cd` va `Get-Location` `[TESTED]`.

---

## C. HBTool kundalik buyruqlari

Asosiy diagnostika buyruqlari `[TESTED]`; servis holatini o'zgartiradigan buyruqlar `[SYNTAX-CHECKED]`.

### Asosiy buyruqlar

```powershell
# HBTool versiyasini ko'rsatish.
.\hbtool.cmd --version

# HBTool diagnostikasini ishga tushirish: DB, registratsiya, servis va log holati.
.\hbtool.cmd doctor

# HBTool fon servisining joriy URL manzilini ko'rsatish.
.\hbtool.cmd service status

# HBTool ma'lumotlar bazasining samarali yo'lini ko'rsatish.
.\hbtool.cmd debug paths db
```

### Xizmatni boshqarish

```powershell
# Fon servisni ishga tushirish; agar yo'q bo'lsa yangisini yaratadi.
.\hbtool.cmd service start

# Fon servisni to'xtatish; faqat HBTool registratsiyasiga ta'sir qiladi.
.\hbtool.cmd service stop

# Fon servisni qayta ishga tushirish; DB o'zgarishidan keyin kerak.
.\hbtool.cmd service restart

# Ishlab turgan HBTool servisining /api/info ma'lumotini olish.
.\hbtool.cmd api get /api/info
```

`service start`, `service stop`, `service restart` bu yerda `[SYNTAX-CHECKED]`, chunki ular servis holatini o'zgartiradi va hujjatlashtirish vaqtida bajarilmadi. Qolganlari `[TESTED]`.

### Qachon ishlatish kerak

| Buyruq | Qachon ishlatiladi |
|---|---|
| `.\hbtool.cmd` | Kundalik ishni boshlash uchun. |
| `.\hbtool.cmd --version` | Qaysi versiya ishlayotganini tasdiqlash uchun. |
| `.\hbtool.cmd doctor` | Har qanday noodatiy xatodan oldin. |
| `.\hbtool.cmd service status` | Servis bor-yo'qligini tez tekshirish uchun. |
| `.\hbtool.cmd service start` | Servis to'xtab qolgan, lekin qayta ishga tushirish kerak bo'lganda. |
| `.\hbtool.cmd service stop` | Xizmatni ataylab to'xtatish kerak bo'lganda. |
| `.\hbtool.cmd service restart` | Konfiguratsiya yoki DB yo'li o'zgarganda. |
| `.\hbtool.cmd api get /api/info` | Servis haqiqatan javob berayotganini tasdiqlash uchun. |

---

## D. O'rnatilgan OpenCode buyruqlari

Bu buyruqlar faqat o'rnatilgan OpenCode ga ta'sir qiladi. Ular HBTool servisini boshqarmaydi.

```powershell
# O'rnatilgan OpenCode versiyasini ko'rsatish.
opencode --version

# O'rnatilgan OpenCode fon servisi holatini ko'rsatish.
opencode service status

# O'rnatilgan OpenCode fon servisni ishga tushirish.
opencode service start

# O'rnatilgan OpenCode fon servisni to'xtatish.
opencode service stop

# O'rnatilgan OpenCode global yo'llarini, shu jumladan DB yo'lini ko'rsatish.
opencode debug paths
```

Tasdiqlash: `opencode --version`, `opencode service status`, `opencode debug paths` — `[TESTED]`; `opencode service start` va `opencode service stop` — `[SYNTAX-CHECKED]` (`opencode service --help` orqali).

Eslatma: `opencode debug paths` chiqishida `db D:\OpenCodeData\opencode.db` ko'rsatiladi. Bu o'rnatilgan OpenCode bazasi, HBTool bazasi emas.

---

## E. PowerShell HBTool ishga tushirgich muammosi

### Muammo tavsifi

PowerShell profilida `hbtool` nomli funktsiya mavjud edi va u to'g'ridan-to'g'ri:

```powershell
# Muammoli eski funktsiya: hbtool.cmd ni aylanib o'tadi.
function hbtool { bun run --cwd "D:\opencode-dev\hbtool-dev\packages\cli" src/index.ts @args }
```

Bu `hbtool.cmd` ni bosib o'tadi va shuning uchun uning `HBTOOL_DB` ajratish konfiguratsiyasini ham bosib o'tadi. Natijada dev HBTool yana `OPENCODE_DB` ni meros qilib olishi mumkin.

Hozirgi kuzatilgan holat: profil faylida shu funktsiya mavjud (`$PROFILE`), lekin tekshirish vaqtida `Get-Command hbtool -All` faqat `hbtool.cmd` ni ko'rsatdi (tekshiruv seansi profilni yuklamagan bo'lishi mumkin). Shuning uchun eng ishonchli usul — `.\hbtool.cmd`.

### Buyruq qaror topishini tekshirish

```powershell
# hbtool nomi qanday aniqlanishini ko'rsatish: Function yoki Application ekanligini tekshiradi.
Get-Command hbtool -All | Format-List CommandType, Name, Source, Path, Definition
```

Agar `CommandType = Function` va `Definition` ichida `bun run --cwd` bo'lsa, profil funktsiyasi ustunlik qilmoqda.

### Vaqtinchalik, faqat joriy seans uchun yechim

```powershell
# Joriy PowerShell seansida hbtool ni to'g'ri .cmd ishga tushirgichiga yo'naltirish.
function hbtool { & "D:\opencode-dev\hbtool-dev\hbtool.cmd" @args }

# Tuzatishdan keyin qaror topishni qayta tekshirish.
Get-Command hbtool -All | Format-List CommandType, Name, Source, Path, Definition
```

Bu o'zgarish faqat joriy PowerShell seansida yashaydi. Yangi seans ochilsa, eski funktsiya qaytadan paydo bo'lishi mumkin.

### Ixtiyoriy doimiy PowerShell profili yechimi

Diqqat: bu bo'lim faqat tavsif. Hujjat yaratish vaqtida profil o'zgartirilmadi.

```powershell
# Profil fayli yo'lini ko'rsatish.
$PROFILE

# Profil fayli mavjudligini tekshirish.
Test-Path $PROFILE

# Profilni matn muharririda ochish.
notepad $PROFILE

# PROFIL ICHIGA QO'SHILADIGAN FUNKSIYA (mavjud eski hbtool funktsiyasi o'rniga).
function hbtool { & "D:\opencode-dev\hbtool-dev\hbtool.cmd" @args }

# Profilni joriy seansga qayta yuklash.
. $PROFILE

# Doimiy tuzatishdan keyin qaror topishni tasdiqlash.
Get-Command hbtool -All | Format-List CommandType, Name, Source, Path, Definition
```

Eski funktsiyani o'chirish yoki uni yuqoridagi bilan almashtirish kerak. Aks holda keyingi ta'rif ustunlik qiladi. Profilga boshqa hech narsa qo'shilmaganligiga ishonch hosil qiling.

### Eng ishonchli qoida

```powershell
# Loyiha ichida doim shu buyruqni ishlatish; bu hbtool.cmd ni kafolatlaydi.
.\hbtool.cmd
```

---

## F. Ma'lumotlar bazasi buyruqlari va diagnostika

### Muhit o'zgaruvchilarini tekshirish

```powershell
# Joriy seansdagi OPENCODE_DB qiymatini ko'rsatish.
$env:OPENCODE_DB

# Joriy seansdagi HBTOOL_DB qiymatini ko'rsatish (hbtool.cmd ichida o'rnatiladi, tashqarida bo'sh bo'lishi normal).
$env:HBTOOL_DB

# OPENCODE_DB ning Process darajasidagi qiymatini o'qish.
[Environment]::GetEnvironmentVariable("OPENCODE_DB", "Process")

# OPENCODE_DB ning User darajasidagi qiymatini o'qish.
[Environment]::GetEnvironmentVariable("OPENCODE_DB", "User")

# OPENCODE_DB ning Machine darajasidagi qiymatini o'qish.
[Environment]::GetEnvironmentVariable("OPENCODE_DB", "Machine")

# HBTOOL_DB ning User darajasidagi qiymatini o'qish (doimiy o'rnatilmagan bo'lishi kerak).
[Environment]::GetEnvironmentVariable("HBTOOL_DB", "User")
```

`OPENCODE_DB` foydalanuvchi darajasida `D:\OpenCodeData\opencode.db` ga o'rnatilgan. `HBTOOL_DB` doimiy emas: uni faqat `hbtool.cmd` o'z jarayonida o'rnatadi. Bu ikki o'zgaruvchini aralashtirmang.

### Samarali DB yo'lini aniqlash

```powershell
# HBTool uchun samarali DB yo'lini ko'rsatish.
.\hbtool.cmd debug paths db

# HBTool diagnostikasi orqali DB manbai va yo'lini ko'rish.
.\hbtool.cmd doctor

# O'rnatilgan OpenCode uchun samarali DB yo'lini ko'rish.
opencode debug paths
```

`hbtool.cmd` ichida manba `HBTOOL_DB environment variable` deb ko'rsatilishi kerak. Bu ajratish to'g'ri ishlayotganining belgisi.

### Fayl mavjudligi, hajmi va vaqti

```powershell
# Ikkala DB faylining mavjudligi, hajmi va oxirgi o'zgartirilgan vaqtini ko'rish.
Get-Item "D:\OpenCodeData\opencode.db", "D:\OpenCodeData\hbtool-dev.db" | Select-Object FullName, Length, LastWriteTime | Format-Table -AutoSize

# DB papkasidagi barcha fayllarni, jumladan WAL va SHM fayllarini ko'rish.
Get-ChildItem "D:\OpenCodeData" -Force | Select-Object Name, Length, LastWriteTime | Format-Table -AutoSize

# DB papkasi mavjudligini tekshirish.
Test-Path "D:\OpenCodeData"
```

`opencode.db-wal`, `opencode.db-shm`, `hbtool-dev.db-wal`, `hbtool-dev.db-shm` fayllari SQLite tomonidan boshqariladi. Ularni qo'lda ko'chirmang yoki o'chirmang.

### Katalogga yozish imkoniyatini xavfsiz sinash

```powershell
# Noyob vaqtinchalik prob fayli nomini yaratish.
$probe = Join-Path "D:\OpenCodeData" ("hbtool-probe-" + [guid]::NewGuid().ToString("N") + ".tmp")

# Prob faylini yaratib, katalogga yozish mumkinligini tekshirish.
Set-Content -Path $probe -Value ""

# Prob faylini darhol o'chirish.
Remove-Item -Path $probe -Force
```

Bu faqat kichik vaqtinchalik fayl yaratadi va o'chiradi. DB ga tegmaydi. Hujjat vazifasida bajarilmadi — `[UNVERIFIED]`.

### SQLite butunligini tekshirish

```powershell
# Faqat o'qish rejimida ishlaydigan tekshiruv skriptini yaratish.
@'
import { Database } from "bun:sqlite"
const file = process.argv[2]
const db = new Database(file, { readonly: true })
console.log(db.query("PRAGMA quick_check").get())
db.close()
'@ | Set-Content -Encoding utf8 "$env:TEMP\hbtool-quickcheck.ts"

# O'rnatilgan OpenCode bazasining quick_check natijasini ko'rish.
bun "$env:TEMP\hbtool-quickcheck.ts" "D:\OpenCodeData\opencode.db"

# HBTool ishlab chiqish bazasining quick_check natijasini ko'rish.
bun "$env:TEMP\hbtool-quickcheck.ts" "D:\OpenCodeData\hbtool-dev.db"
```

`quick_check` ma'lumotlarni o'zgartirmaydi. `hbtool doctor` ham xuddi shu tekshiruvni o'z ichiga oladi.

---

## G. Fon servisini boshqarish

Fon servis — fon jarayoni sifatida ishlab turgan mahalliy API server. U registratsiya fayli orqali o'zining URL, PID va versiyasini e'lon qiladi. HBTool `service-local.json` dan, o'rnatilgan OpenCode `service.json` dan foydalanadi. Bu ikki registratsiya aralashmaydi.

```powershell
# HBTool servisining joriy holatini ko'rish.
.\hbtool.cmd service status

# HBTool servisining /api/info javobini olish.
.\hbtool.cmd api get /api/info

# O'rnatilgan OpenCode servisi holatini ko'rish.
opencode service status

# HBTool registratsiyasidan faqat PID ni o'qish (parol ko'rsatilmaydi).
$reg = Get-Content "C:\Users\user\.local\state\opencode\service-local.json" -Raw | ConvertFrom-Json
$reg.pid

# Shu PID bo'yicha jarayon haqida ma'lumot olish.
Get-Process -Id $reg.pid | Format-List Id, ProcessName, StartTime, Path

# HBTool logining oxirgi 40 qatorini ko'rish.
Get-Content "C:\Users\user\.local\share\opencode\log\opencode-local.log" -Tail 40
```

Tirik jarayon va sog'lom servis bir xil narsa emas. Jarayon tirik bo'lsa ham `/api/info` HTTP 500 yoki 503 qaytarishi, yoki umuman javob bermasligi mumkin. `doctor` registratsiyani, PID ni va `/api/info` ni birgalikda tekshiradi.

Hech qachon barcha `bun.exe` jarayonlarini o'ldirmang. Faqat registratsiyada yozilgan PID bilan ishlash mumkin, va u ham faqat aniq sabab bo'lganda.

---

## H. Xatolarni bartaraf etish jadvali

| Muammo | Ma'nosi | Diagnostika buyruqi | Xavfsiz tuzatish | QILMASLIK kerak |
|---|---|---|---|---|
| `Background service failed to start` | Servis javob berdi, lekin ishga tusha olmadi yoki client undan foydalana olmadi. | `.\hbtool.cmd doctor # sabab, log va keyingi qadamni ko'rsatadi` | Xato xabaridagi `Boot error`, `Database` va `Service log` qatorlarini o'qing. Keyin `.\hbtool.cmd service restart # xizmatni qayta ishga tushiradi`. | Eski xatoni o'chirish uchun DB ni o'chirmang. |
| `SQLiteError: unable to open database file` | SQLite DB faylini yoki papkani ocha olmadi. | `.\hbtool.cmd doctor # DB yo'li, katalog va quick_check holati` | Papka mavjudligi va huquqini tekshiring. Kerak bo'lsa faqat tasdiqlangan ruxsat tuzatishni qo'llang. | DB ni o'chirmang, WAL/SHM ni o'chirmang, keng ACL o'zgartirmang. |
| DB papkasi topilmadi | `D:\OpenCodeData` yo'q yoki noto'g'ri yo'l ko'rsatilgan. | `Test-Path "D:\OpenCodeData" # papka bor-yo'qligini tekshiradi` | To'g'ri papkani tiklang yoki `hbtool.cmd` dagi yo'lni tekshiring. | Noto'g'ri papkani yaratib, eski DB yo'qolganga o'xshash holat yaratmang. |
| DB ga kirish rad etildi | Joriy foydalanuvchining yozish huquqi yetarli emas. | `icacls "D:\OpenCodeData" # huquqlarni ko'rish` | Faqat muammo tasdiqlangach tor doiradagi `icacls` tuzatishi. | Administrator rejimini kundalik ishga ishlatmang; butun diskka huquq bermang. |
| Stale service registration | Registratsiyadagi PID endi mavjud emas. | `.\hbtool.cmd doctor # stale registration haqida ogohlantiradi` | `.\hbtool.cmd service start # eski registratsiyani bir marta tozalab, yangi servisni ishga tushuradi`. | Boshqa servisning `service.json` faylini o'chirmang. |
| HTTP 500 | Servis jarayoni tirik, lekin boot fail holatida. | `.\hbtool.cmd doctor # failed boot va oxirgi xatoni ko'rsatadi` | Sababni tuzating, so'ng `.\hbtool.cmd service restart # tuzatishdan keyin qayta ishga tushuradi`. | Tirik servisni qayta-qayta avtomatik tiklashga urinmang. |
| HTTP 503 | Servis hali ishga tushish jarayonida yoki vaqtincha tayyor emas. | `.\hbtool.cmd api get /api/info # joriy holatni so'rash` | Bir necha soniya kuting, keyin `.\hbtool.cmd service status # holatni qayta tekshiradi` bilan tekshiring. | Darhol servisni o'chirib qayta ishga tushirmang. |
| Port yoki ulanish muammosi | Registratsiyadagi eski port band bo'lishi yoki boshqa jarayon javob berishi mumkin. | `.\hbtool.cmd doctor # registratsiya, PID va health holati` | `.\hbtool.cmd service restart # yangi registratsiya va port bilan qayta ishga tushuradi` yoki port konfiguratsiyasini tekshiring. | `bun.exe` larning hammasini o'ldirmang; begona jarayonlarga tegmang. |
| `hbtool` PowerShell funktsiyasiga tushib qolgan | `hbtool` to'g'ridan-to'g'ri `bun run --cwd` ni chaqirib, `hbtool.cmd` ni aylanib o'tadi. | `Get-Command hbtool -All | Format-List CommandType, Name, Source, Path, Definition # manzilni ko'rsatadi` | `.\hbtool.cmd # ishonchli ishga tushirgich` ishlating yoki joriy seans uchun `function hbtool { & "D:\opencode-dev\hbtool-dev\hbtool.cmd" @args } # faqat joriy seans uchun tuzatish` qo'llang. | Profilni nazoratsiz o'zgartirmang; eski funktsiyani saqlab qo'ymang. |
| `doctor` da eski xato ko'rinishi | Bu joriy emas, balki logda saqlangan tarixiy yozuv bo'lishi mumkin. | `.\hbtool.cmd doctor # "last error" qatori va uning vaqti` | Joriy `health` va `process` qatorlariga qarang. Eski yozuv joriy muammo bo'lmasa, e'tiborsiz qoldiring. | Eski log yozuvi tufayli sog'lom servisni o'chirmang. |

Joriy va tarixiy xatolarni farqlang: `doctor` chiqishidagi `health ok` va `process alive` joriy holat, `last error` esa logdan olingan oxirgi yozuv bo'lib, eski sanaga ega bo'lishi mumkin.

---

## I. Loglarni ko'rish

```powershell
# HBTool logining oxirgi 40 qatorini ko'rish.
Get-Content "C:\Users\user\.local\share\opencode\log\opencode-local.log" -Tail 40

# HBTool logining oxirgi 100 qatorini ko'rish.
Get-Content "C:\Users\user\.local\share\opencode\log\opencode-local.log" -Tail 100

# Xato, SQLite va servis ishga tushish xatolarini filtrlash.
Select-String -Path "C:\Users\user\.local\share\opencode\log\opencode-local.log" -Pattern "ERROR|SQLite|boot failed" | Select-Object -Last 40

# O'rnatilgan OpenCode logini alohida ko'rish.
Get-Content "C:\Users\user\.local\share\opencode\log\opencode.log" -Tail 40

# O'rnatilgan OpenCode logida xatolarni filtrlash.
Select-String -Path "C:\Users\user\.local\share\opencode\log\opencode.log" -Pattern "ERROR|SQLite|boot failed" | Select-Object -Last 40
```

Yordam so'raganda quyidagilarni ulashing:

- `.\hbtool.cmd --version` chiqishi.
- `.\hbtool.cmd doctor` chiqishi.
- To'liq xato xabari, ayniqsa `Boot error`, `Database`, `Service log` qatorlari.
- Muammo boshlangan vaqt va oxirgi o'zgarishlar.

Ulashmang: servis parollari, autentifikatsiya tokenlari, API kalitlari, shaxsiy session identifikatorlari yoki registratsiya fayli ichidagi `password` maydoni.

---

## J. Ma'lumotlar bazasi va tiklash xavfsizligi

### Asosiy qoidalar

- `opencode.db` — o'rnatilgan OpenCode tarixi. Uni hech qachon o'chirmang.
- `hbtool-dev.db` — ishlab chiqish HBTool bazasi. Dastlab u bo'sh bo'ladi, chunki eski sessionlar `opencode.db` da qolgan.
- WAL fayli (`-wal`) hali asosiy faylga yozilmagan o'zgarishlarni tutadi. SHM fayli (`-shm`) WAL uchun umumiy xaritadir. Ikkalasi SQLite tomonidan boshqariladi.
- Faol DB faylini va uning WAL/SHM fayllarini qo'lda nusxalash noto'g'ri. Buning o'rniga SQLite ning `VACUUM INTO` yoki rasmiy backup mexanizmidan foydalanish kerak.
- `PRAGMA quick_check` DB tuzilmasidagi mantiqiy muammolarni tekshiradi, ma'lumotlarni o'zgartirmaydi.

### ADVANCED: xavfsiz ko'chirish / VACUUM INTO

Bu bo'lim faqat sizning aniq qaroringiz bilan bajariladi. Ushbu hujjat yaratish vaqtida hech qanday migratsiya yoki VACUUM bajarilmadi.

```powershell
# Eslatma: ikkala servis ham to'xtatilgan bo'lishi kerak; bu buyruq HBTool servisni to'xtatadi.
.\hbtool.cmd service stop

# O'rnatilgan OpenCode servisini to'xtatish.
opencode service stop

# Maqsad fayli yo'qligini tekshirish skriptini yaratish; bor bo'lsa ustiga yozmaydi.
@'
import { Database } from "bun:sqlite"
const from = "D:/OpenCodeData/opencode.db"
const to = "D:/OpenCodeData/hbtool-dev.db"
if (await Bun.file(to).exists()) throw new Error("Maqsad fayli mavjud; ustiga yozmayman")
const source = new Database(from, { readonly: true })
console.log("source quick_check:", source.query("PRAGMA quick_check").get())
source.run(`VACUUM INTO '${to}'`)
source.close()
const target = new Database(to, { readonly: true })
console.log("target quick_check:", target.query("PRAGMA quick_check").get())
target.close()
'@ | Set-Content -Encoding utf8 "$env:TEMP\hbtool-clone-db.ts"

# Ko'chirishni bajarish: faqat yangi fayl yaratadi, asl DB ga tegmaydi.
bun "$env:TEMP\hbtool-clone-db.ts"

# HBTool ni yangi DB bilan ishga tushurish.
.\hbtool.cmd
```

Oldindan bajarilishi shart: ishonchli zaxira nusxasi mavjudligi, ikkala servisning to'xtatilganligi va maqsad faylining yo'qligi. Agar tekshiruv muvaffaqiyatsiz bo'lsa, hech narsani o'chirmang va yangi DB ga o'tmang.

---

## K. Windows administrator va ruxsat buyruqlari

Kundalik HBTool ishida administrator rejimi kerak emas. Faqat haqiqiy ruxsat muammosi tasdiqlanganda foydalaning.

### Administrator PowerShell ni ochish

1. `Ctrl+Shift+Esc` bilan Vazifalar menejerini oching.
2. `Fayl` → `Yangi vazifani ishga tushurish`.
3. `powershell` yozing.
4. `Administrator huquqlari bilan vazifani yaratish` katagini belgilang.
5. `OK` bosing.

### Tekshirish va ruxsatlar

```powershell
# Joriy seans administrator ekanligini tekshirish (True bo'lishi kerak).
([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)

# DB papkasining hozirgi huquqlarini ko'rish.
icacls "D:\OpenCodeData"

# Joriy foydalanuvchi nomini aniqlash.
$account = "$env:USERDOMAIN\$env:USERNAME"

# FAQAT tasdiqlangan ruxsat muammosi bo'lganda: papkaga Modify huquqini berish.
icacls "D:\OpenCodeData" /grant "${account}:(OI)(CI)M"
```

Oxirgi buyruq `[UNVERIFIED]` va xavfli bo'lib, kundalik texnik xizmat emas. U ilgari haqiqiy ruxsat muammosi yuz berganda ishlatilgan. Keng yoki butun disk bo'yicha o'zgartirishlardan saqlaning.

---

## L. Ishlab chiqish, test va build buyruqlari

Ishchi katalog: loyiha ildizi yoki tegishli paket papkasi. Hamma script nomlari `package.json` dan olingan.

```powershell
# Loyiha ildizidan barcha paketlarning tsc tip tekshiruvi.
bun run typecheck:tsc

# CLI paketiga o'tish.
cd packages\cli

# CLI paketining tsc tip tekshiruvi.
bun run typecheck:tsc

# Diagnostika va doctor testlari.
bun test test\service-diagnostics.test.ts test\doctor.test.ts

# Servis testlari.
bun test test\service.test.ts

# Server paketiga o'tish.
cd ..\server

# Server service-status va process testlari.
bun test test\service-status.test.ts test\process.test.ts

# CLI paketiga qaytish.
cd ..\cli

# CLI ilovasini build qilish.
bun run build

# CLI ning Node build varianti.
bun run build:node

# Loyiha ildiziga qaytish.
cd ..\..

# Git holatini ko'rish.
git status --short

# O'zgarishlar statistikasini ko'rish.
git diff --stat
```

Muhim eslatmalar:

- `bun run typecheck:tsc` oldingi sessiyada muvaffaqiyatli bo'lgan: 34/34 paket.
- Diagnostika va doctor testlari: 11 passed, 0 failed.
- Servis testlari: 29 passed, 3 skipped, 0 failed.
- Server service testlari: 6 passed, 0 failed.
- Ba'zi mavjud testlar OpenCode/HBTool rebrendingi va `debug-paths` farqi tufayli oldin xato bergan. Ular ushbu hujjat vazifasida qayta ishga tushirilmadi, shuning uchun tuzatilgan deb da'vo qilinmaydi.
- `bun run typecheck` buyruqi oldin muvaffaqiyatsiz bo'lgan: o'rnatilgan Bun muhitida `bun check` scripti mavjud emas. Bu ma'lum cheklov, muvaffaqiyatli buyruq emas.
- Loyiha ildizidagi `bun test` ataylab o'chirilgan: `package.json` da u xato chiqaradi. Testlar paket papkalaridan ishga tushiriladi.

---

## M. Tavsiya etilgan kundalik ish tartibi

```powershell
# Loyiha ildiziga o'tish.
cd D:\opencode-dev\hbtool-dev

# HBTool ni ochish / ulanish.
.\hbtool.cmd

# Versiyani tasdiqlash.
.\hbtool.cmd --version

# Servis holatini tekshirish.
.\hbtool.cmd service status

# To'liq diagnostikani ishga tushirish.
.\hbtool.cmd doctor

# O'rnatilgan OpenCode ga tegmasdan uning holatini ko'rish.
opencode service status

# Muammo yuzaga kelsa, loglarni ko'rish.
Get-Content "C:\Users\user\.local\share\opencode\log\opencode-local.log" -Tail 40
```

Kundalik oddiy buyruqlar: `cd`, `Get-Location`, `.\hbtool.cmd`, `.\hbtool.cmd --version`, `.\hbtool.cmd service status`, `.\hbtool.cmd doctor`, `opencode service status`.

Faqat muammo yuzaga kelganda: loglarni o'qish, `Get-Command`, `icacls`, `Get-Process`, `quick_check`, test va build buyruqlari, administrator seansi.

Xavfli yoki kamdan-kam: `service stop`, `service restart`, `opencode service stop`, profil o'zgartirish, migratsiya va VACUUM.

---

## N. Tez ma'lumot jadvali

| Buyruq | Ma'no | Qachon | Xavf | Test holati |
|---|---|---|---|---|
| `cd D:\opencode-dev\hbtool-dev # loyiha ildiziga o'tish` | Loyiha ildiziga o'tish | Har seansda | SAFE | `[TESTED]` |
| `Get-Location # joriy papkani ko'rsatish` | Joriy papkani ko'rsatish | Yo'nalish shubha bo'lganda | SAFE | `[TESTED]` |
| `.\hbtool.cmd # HBTool ni ishga tushurish` | HBTool ni ochish | Kundalik | CAUTION | `[UNVERIFIED]` |
| `.\hbtool.cmd --version # versiyani ko'rsatish` | Versiyani ko'rsatish | Tekshirish uchun | SAFE | `[TESTED]` |
| `.\hbtool.cmd doctor # to'liq diagnostika` | To'liq diagnostika | Xato bo'lganda | SAFE | `[TESTED]` |
| `.\hbtool.cmd service status # servis URL ni ko'rsatish` | Servis holati | Kundalik | SAFE | `[TESTED]` |
| `.\hbtool.cmd service start # servisni ishga tushurish` | Servisni ishga tushurish | To'xtab qolganda | CAUTION | `[SYNTAX-CHECKED]` |
| `.\hbtool.cmd service stop # servisni to'xtatish` | Servisni to'xtatish | Ataylab to'xtatish kerak bo'lganda | CAUTION | `[SYNTAX-CHECKED]` |
| `.\hbtool.cmd service restart # servisni qayta ishga tushurish` | Servisni qayta ishga tushurish | Konfiguratsiya o'zgarganda | CAUTION | `[SYNTAX-CHECKED]` |
| `.\hbtool.cmd api get /api/info # servis javobini olish` | Servis javobi | Sog'likni tekshirish | SAFE | `[TESTED]` |
| `.\hbtool.cmd debug paths db # samarali DB yo'lini ko'rsatish` | Samarali DB yo'li | Ajratishni tekshirish | SAFE | `[TESTED]` |
| `opencode --version # o'rnatilgan versiyani ko'rsatish` | O'rnatilgan versiya | Farqni tekshirish | SAFE | `[TESTED]` |
| `opencode service status # o'rnatilgan servis holati` | O'rnatilgan servis holati | Kundalik | SAFE | `[TESTED]` |
| `opencode debug paths # o'rnatilgan yo'llarni ko'rsatish` | O'rnatilgan yo'llar | DB yo'lini tekshirish | SAFE | `[TESTED]` |
| `Get-Command hbtool -All ... # buyruq manbasini aniqlash` | Buyruq manbasi | Profil muammosida | SAFE | `[TESTED]` |
| `Get-Content ... -Tail 40 # log oxirini o'qish` | Log oxiri | Muammoda | SAFE | `[TESTED]` |
| `Select-String ... -Pattern ... # logda xato qidirish` | Log qidiruvi | Muammoda | SAFE | `[TESTED]` |
| `Test-Path "D:\OpenCodeData" # papka mavjudligini tekshirish` | Papka mavjudligi | DB muammosida | SAFE | `[TESTED]` |
| `icacls "D:\OpenCodeData" # huquqlarni ko'rish` | Huquqlar | Ruxsat muammosida | SAFE | `[UNVERIFIED]` |
| `bun run typecheck:tsc # tip tekshiruvi` | Tip tekshiruvi | Kod o'zgartirganda | SAFE | `[TESTED]` oldingi sessiyada |
| `bun test ... # testlarni ishga tushurish` | Testlar | Kod o'zgartirganda | SAFE | `[TESTED]` oldingi sessiyada |
| `bun run build # CLI build qilish` | CLI build | Build kerak bo'lganda | CAUTION | `[SYNTAX-CHECKED]` |
| `VACUUM INTO # DB ko'chirish` | DB ko'chirish | Faqat aniq qaror bilan | ADVANCED | `[UNVERIFIED]` |

---

## O. Muhim qoidalar

- Loyiha ichida doim `.\hbtool.cmd` ishlating.
- O'rnatilgan OpenCode bilan ishlab chiqish HBTool ni aralashtirmang.
- Turli versiyalar bitta bazani ishlatmasin; bazalar ataylab ajratilgan, bu qarorisiz ularni yana birlashtirmang.
- Ishga tushirish muammosini hal qilish uchun asl DB ni hech qachon o'chirmang.
- SQLite foydalanayotganda WAL yoki SHM fayllarini o'chirmang yoki qo'lda ko'chirmang.
- Hech qachon barcha `bun.exe` jarayonlarini o'ldirmang.
- Doimiy muhit o'zgaruvchilarini ularning ta'sirini tushunmasdan o'zgartirmang.
- Servis parollari, tokenlar va API kalitlarini hech qaerga yozmang yoki ulashmang.
- Murakkab tuzatishdan oldin `.\hbtool.cmd doctor` ni ishga tushuring.
- Destruktiv o'zgarishlardan oldin loglarni o'qing va zaxira nusxasini tasdiqlang.

---

**Hujjat fayli:** `D:\opencode-dev\hbtool-dev\HBTOOL-commands.md`
