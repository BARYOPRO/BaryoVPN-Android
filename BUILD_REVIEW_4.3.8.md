# Baryo VPN 4.3.8 — بررسی هماهنگی و عملکرد

تاریخ: 2026-09-29

## خروجی نهایی

- نام اپ: **Baryo VPN**
- نسخه: **4.3.8**
- Android versionCode: **128**
- package: `com.app.baryovpnandroid`
- minSdk: 24
- target/compile SDK: 36
- ABIها: `arm64-v8a`, `armeabi-v7a`, `x86`, `x86_64`
- فایل خروجی: `android/app/build/outputs/apk/release/Baryo VPN 4.3.8.apk`
- حجم: حدود 212 MB
- SHA-256: `ec5e44871d7b32f23843cc8a3144db159da71d97911fcb7ca9a0d362ea7ca5e8`

> این فایل برای QA و نصب تستی ساخته شده است. Gradle release variant فعلی هنوز با debug keystore امضا می‌شود؛ برای انتشار عمومی باید signingConfig و keystore اختصاصی تنظیم شود.

## تغییرات انجام‌شده

### 1. نام‌گذاری و نسخه‌های بعدی

- نسخه از 4.3.7 به 4.3.8 ارتقا یافت.
- versionCode از 127 به 128 افزایش یافت.
- اسکریپت release از این پس نسخه را از `app.config.ts` می‌خواند و خروجی را با فرمت زیر می‌سازد:

```text
Baryo VPN <version>.apk
```

بنابراین برای نسخه‌های بعدی فقط version/versionCode در `app.config.ts` تغییر می‌کند و نام APK نیز خودکار نسخه‌ای خواهد بود.

### 2. سرعت انتخاب پروفایل در لیست‌های بزرگ

- در `selection.ts` یک index واحد برای `byId`، `bySource` و پروفایل‌های Manual اضافه شد.
- صفحهٔ Servers دیگر برای هر Subscription کل آرایهٔ پروفایل‌ها را دوباره `filter` نمی‌کند.
- انتخاب پروفایل همچنان ابتدا در حافظه اعمال می‌شود و ذخیره‌سازی AsyncStorage در پس‌زمینه انجام می‌گیرد؛ بنابراین کلیک روی هر کانفیگ منتظر SecureStore/AsyncStorage نمی‌ماند.
- `VpnProvider` نیز selected profile را از Map می‌خواند، نه با جست‌وجوی خطی در هر رندر.
- `FlatList` همچنان virtualized است و فقط تعداد محدودی از ردیف‌ها را در هر batch رندر می‌کند.

نتیجهٔ مورد انتظار: با 300 کانفیگ، نمایش تب، اسکرول و انتخاب پروفایل نباید به‌خاطر اسکن‌های تکراری یا رندر کل لیست کند شود.

### 3. هماهنگی تنظیمات و قابلیت‌ها

در بازبینی اتصال، تنظیمات اصلی با Xray config builder و native module بررسی شد:

- DNS modes و DoH/DoT validation
- TLS minimum version و certificate validation
- UDP / QUIC / TCP transport policy
- MTU و connection idle window
- Mux و محدودیت concurrency
- fragment settings
- fallback chain و profile selection
- scheduled subscription refresh
- حفظ انتخاب کاربر پس از refresh اشتراک
- جلوگیری از جایگزینی snapshot سالم با payload کاملاً خراب

قواعد ناسازگار اصلی قبلاً در config/security inspection رد می‌شوند؛ ازجمله REALITY بدون public key، TLS/REALITY بدون SNI لازم، UDP-required profile در حالتی که UDP خاموش است و DoH/DoT نامعتبر.

## تست‌ها و اعتبارسنجی

- TypeScript: `tsc --noEmit` موفق
- Subscription import/config tests: **62 تست موفق**
- تست جدید 300 پروفایل: parse، index و حفظ identity موفق
- تست زمان 300 پروفایل: کمتر از 1 ثانیه در محیط Sandbox
- `expo prebuild --platform android --no-install`: موفق
- `:app:assembleRelease`: موفق
- bundle با 1799 module: موفق
- APK metadata: versionName `4.3.8`, versionCode `128`
- ABIهای چهارگانه داخل APK موجود هستند

## محدودیت و نکتهٔ واقع‌بینانه

بهینه‌سازی UI و جست‌وجو انجام شده و مسیر انتخاب پروفایل asynchronous نیست. با این حال سرعت اتصال واقعی به latency، DNS، TLS handshake، وضعیت سرور و شبکهٔ کاربر وابسته است و هیچ APKای نمی‌تواند برای هر کانفیگ زمان اتصال ثابت تضمین کند. برای تجربهٔ بهتر، گزینهٔ Ping all می‌تواند latency را ثبت کند و مرتب‌سازی Lowest latency از آن استفاده می‌کند؛ اما تست صدها سرور به‌صورت هم‌زمان توصیه نمی‌شود چون خودش می‌تواند شبکه و باتری را درگیر کند.

## ساخت نسخه‌های بعدی

```bash
cd /home/ubuntu/workspace/BaryoVPN_Source_4.3.7
source scripts/android-env.sh
./scripts/build-android-release.sh
```

این دستور APK نسخه‌گذاری‌شدهٔ خودکار را در مسیر زیر می‌سازد:

```text
android/app/build/outputs/apk/release/Baryo VPN <version>.apk
```
