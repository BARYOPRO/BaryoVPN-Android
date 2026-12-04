# Baryo VPN 4.2.0 — ممیزی تداخل قابلیت‌ها، باگ‌ها و پایداری

## محدودهٔ بررسی

این ممیزی روی مسیرهای TypeScript/React Native، ذخیره‌سازی محلی، parser و subscription، ساخت کانفیگ Xray، چرخهٔ اتصال و قطع VPN، recoveryهای native اندروید، Worker زمان‌بندی‌شده، مجوز VPN، fallback chain، routing و تست‌های موجود انجام شد. هیچ قابلیت یا فایل اجرایی حذف نشده است.

## اصلاحات اعمال‌شده

### ۱. جلوگیری از duplicate در افزودن Subscription

در حالت retry پس از timeout یا خطای شبکه، قبل از ساخت منبع جدید URLهای رمزنگاری‌شدهٔ موجود بررسی می‌شوند. بنابراین تلاش دوباره برای همان URL منبع تکراری و پروفایل تکراری تولید نمی‌کند. قفل in-flight قبلی نیز حفظ شد تا double-tap هم duplicate نسازد.

### ۲. اصلاح refresh زمان‌بندی‌شده و stale state

پردازش subscriptionهای زمان‌بندی‌شده به state قدیمی `profiles` و `selectedId` وابسته نبود. refهای داخلی اضافه شدند و effect با فهرست subscriptionهای جاری هماهنگ شد؛ در نتیجه انتخاب پروفایل و restore بعد از background refresh قابل اعتمادتر است.

### ۳. هماهنگ‌سازی Worker بعد از ویرایش Subscription

ویرایش URL یا گزینهٔ Wi‑Fi-only اکنون تنظیمات WorkManager را دوباره پیکربندی می‌کند. پیش از این ممکن بود Worker همچنان URL یا محدودیت شبکهٔ قبلی را نگه دارد.

### ۴. اصلاح تقدم تنظیمات Adaptive Access

حالت Adaptive همچنان برای انتخاب‌های implicit رفتار محافظه‌کارانه دارد، اما انتخاب صریح کاربر را خنثی نمی‌کند:

- انتخاب صریح IPv6 یا Dual دیگر به IPv4 تبدیل نمی‌شود.
- انتخاب صریح UDP یا Both دیگر به TCP تبدیل نمی‌شود.
- گزینهٔ auto هنوز می‌تواند در Adaptive به TCP-first و IPv4-first تبدیل شود.

### ۵. اصلاح تضاد Kill Switch و Allow Bypass

Allow Bypass و Kill Switch هم‌زمان دو سیاست متناقض بودند. در این حالت Kill Switch اولویت ایمنی دارد و `allowBypass` به native ارسال نمی‌شود؛ هیچ گزینه‌ای حذف نشده و فقط ترکیب متناقض به شکل قابل پیش‌بینی حل شده است.

### ۶. هماهنگی MTU بین JS و native

وقتی Auto TUN خاموش است، MTU صریح کاربر اکنون بدون clamp اضافی به native منتقل می‌شود. پیش از این در بعضی حالت‌های Compatibility مقدار پایین‌تر از مقدار انتخابی کاربر تحمیل می‌شد.

### ۷. حفظ fallbackها در automatic retry

Fallback chain بعد از مصرف یک candidate در حافظه باقی نمی‌ماند؛ قبل از retry خودکار دوباره از secure storage بارگذاری می‌شود تا retryهای بعدی ناخواسته بدون fallback اجرا نشوند.

### ۸. جلوگیری از crash ناشی از storage خراب

خواندن JSON خراب در profiles، subscriptions، settings و secure outbound اکنون به state امن fallback می‌کند و باعث crash یا توقف startup نمی‌شود. دادهٔ خراب حذف نشده است؛ فقط تا زمان repair/import بعدی استفاده نمی‌شود.

### ۹. جلوگیری از درخواست هم‌زمان مجوز VPN

اگر چند بار سریع روی Connect زده شود و dialog مجوز Android هنوز باز باشد، درخواست دوم با خطای مشخص رد می‌شود و Promise درخواست اول معلق نمی‌ماند.

### ۱۰. هماهنگ‌سازی سقف حجم subscription

سقف background Worker از ۵ MB به ۲ MB تغییر کرد تا با parser سمت JS یکسان باشد و Worker داده‌ای را قبول نکند که foreground بعداً قادر به parse آن نیست.

### ۱۱. حذف warning مربوط به ESLint module type

`eslint.config.js` به `eslint.config.mjs` تغییر نام داده شد تا warning مربوط به تشخیص مجدد ESM حذف شود؛ رفتار lint تغییر نکرده است.

## تداخل‌ها و رفتارهای مهم شناسایی‌شده

| مورد | نتیجهٔ ممیزی | وضعیت |
|---|---|---|
| Adaptive + انتخاب صریح IPv6/Dual | مقدار صریح قبلاً override می‌شد | اصلاح شد |
| Adaptive + انتخاب صریح UDP/Both | مقدار صریح قبلاً override می‌شد | اصلاح شد |
| Kill Switch + Allow Bypass | دو سیاست متناقض | Kill Switch اولویت دارد؛ حذف قابلیت انجام نشده |
| Auto refresh + ویرایش URL/Wi‑Fi | Worker می‌توانست configuration قدیمی داشته باشد | اصلاح شد |
| retry افزودن subscription | امکان ساخت رکورد تکراری در retryهای خاص | اصلاح شد |
| refresh background + selected profile | امکان استفاده از closure قدیمی | اصلاح شد |
| app allowlist با لیست خالی | اجرای اتصال باید خطای واضح بدهد | از قبل guard داشت و حفظ شد |
| Manual network policy | این profile عمداً برای اتصال رد می‌شود | رفتار طراحی‌شده، حذف نشد |
| `enableUdp=false` + video UDP | UDP/443 block می‌شود | رفتار مورد انتظار، تضاد نیست |
| `enableFakeDns` + sniffing off | FakeDNS همچنان قابل استفاده است؛ restore rule مستقل است | حفظ شد |
| `blockIpv6Leaks` + bypass private | ترتیب ruleها private را قبل از block قرار می‌دهد | بررسی شد و حفظ شد |

## قابلیت‌هایی که در کد وجود دارند ولی اتصال کامل به UI ندارند

این موارد حذف نشده‌اند و فعلاً تغییر رفتاری روی آن‌ها اعمال نشده است:

1. `testProfileAsync` در native module export شده اما مسیر اصلی UI از `pingProfileAsync` استفاده می‌کند.
2. `probeUdpEndpointAsync` در native interface وجود دارد اما caller فعال در اپلیکیشن پیدا نشد.
3. برخی فیلدهای diagnostics و native status برای debug/آینده آماده‌اند اما همهٔ آن‌ها در UI نمایش داده نمی‌شوند.

این‌ها لزوماً bug نیستند؛ برای حذف یا عمومی‌سازی آن‌ها نیاز به تصمیم محصولی شماست. طبق درخواست شما حذف انجام نشد.

## ریسک‌های باقی‌مانده که نیازمند تست واقعی دستگاه هستند

- تفاوت رفتار OEMها در Android 7 تا Android 15/16، مخصوصاً battery optimization، foreground service و VPN permission.
- پشتیبانی واقعی هر transport توسط نسخهٔ bundled libXray و provider؛ parser آن‌ها را normalize می‌کند اما پذیرش نهایی به core و سرور وابسته است.
- تفاوت captive portal، شبکهٔ بدون validation، IPv6 واقعی و تغییر Wi‑Fi/mobile در دستگاه فیزیکی.
- رفتار Android در force-stop کامل اپ؛ این مورد فقط با تست دستی روی چند OEM قابل تأیید است.

## مواردی که بدون تأیید شما حذف نشدند

هیچ API، تنظیم، transport، route، screen، backup field یا قابلیت native حذف نشد. مواردی مثل `testProfileAsync` و `probeUdpEndpointAsync` فقط به‌عنوان APIهای کم‌استفاده گزارش شده‌اند. اگر بخواهید حذف شوند، ابتدا اثرشان روی compatibility و نسخه‌های قدیمی بررسی و برای تأیید جداگانه ارائه می‌شود.

## اعتبارسنجی

- TypeScript: موفق
- Vitest: ۳ فایل تست، ۴۹ تست موفق
- ESLint/Expo lint: موفق، warning قبلی module type حذف شد
- Android Kotlin compile: موفق
- Android release assemble: موفق
- نسخهٔ خروجی: 4.2.0، Version Code 110
- هیچ قابلیت از نسخهٔ قبلی عمداً حذف نشده است.

## پیشنهاد مرحلهٔ بعد

برای افزایش اطمینان، مرحلهٔ بعد باید تست دستگاهی ماتریسی باشد: Android 7/8، Android 10/12، Android 13/14/15/16 روی حداقل یک دستگاه Samsung، Xiaomi و Pixel؛ با سناریوهای اتصال، قطع شبکه، refresh پس‌زمینه، Kill Switch، allowlist/denylist، IPv6، subscription خراب و retry متوالی.

این پیشنهاد نیازمند حذف یا تغییر قابلیت نیست و می‌تواند به‌صورت یک برنامهٔ QA جدا اجرا شود.
