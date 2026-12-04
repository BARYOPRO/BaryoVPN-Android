# Baryo VPN 1.0 — Complete Source Package

این بسته شامل سورس کامل، پروژهٔ Android تولیدشده، native module و `node_modules` نصب‌شده بر اساس `pnpm-lock.yaml` است.

## محتویات

- سورس TypeScript/React Native/Expo
- پروژهٔ Android و Gradle wrapper
- native module و libXray AAR
- `node_modules` نصب‌شده با pnpm 9.12.0
- `package.json` و `pnpm-lock.yaml`
- تست‌ها، گزارش بررسی و اسکریپت‌های ساخت
- manifest وابستگی‌های Android SDK/NDK

## موارد عمداً داخل بسته نیستند

کش‌های قابل‌بازسازی مانند `android/app/build`، `android/.gradle`، `.expo` و cacheهای داخل `node_modules` حذف شده‌اند. APK آماده جداگانه تحویل داده شده است.

Android SDK/NDK در خود سورس پروژه کپی نمی‌شود، چون به محیط وابسته است؛ نسخه‌های لازم دقیقاً در `ANDROID-TOOLCHAIN.md` ثبت شده‌اند و اسکریپت محیط در `scripts/android-env.sh` قرار دارد.

## اجرای پروژه

```bash
cd BaryoVPN_Source_4.3.7
corepack disable 2>/dev/null || true
npx --yes pnpm@9.12.0 install --frozen-lockfile
npx --yes pnpm@9.12.0 exec tsc --noEmit
npx --yes pnpm@9.12.0 test
```

برای ساخت APK در محیطی که Android SDK/NDK نصب شده است:

```bash
source scripts/android-env.sh
./scripts/build-android-release.sh
```

خروجی نسخه‌ای در مسیر زیر قرار می‌گیرد:

```text
android/app/build/outputs/apk/release/Baryo VPN 4.4.0.apk
```

`android/local.properties` مسیر Sandbox فعلی را دارد و در سیستم دیگر باید به مسیر SDK همان سیستم تغییر کند.
