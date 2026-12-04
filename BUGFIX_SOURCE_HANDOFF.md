# BaryoVPN private source handoff

این آرشیو source خصوصی BaryoVPN است و در GitHub منتشر نشده است.

## وضعیت

این بسته شامل source پروژه به‌همراه فیکس lifecycle نسخه فعلی است. فیکس روی `BaryoVpnService.kt` اعمال شده و هدف آن جلوگیری از باقی‌ماندن TUN، network callback، DNS override یا native runtime در exceptionهای startup و shutdown است. مسیرهای `onRevoke` و `onDestroy` نیز در صورت بسته‌بودن executor، cleanup جایگزین دارند تا `RejectedExecutionException` باعث crash نشود.

## اعتبارسنجی انجام‌شده

- `pnpm check` — PASS
- `pnpm lint` — PASS
- `pnpm test` — PASS؛ 17 test files و 194 tests
- `:app:compileReleaseKotlin` — PASS
- `:app:lintVitalRelease` — PASS
- `:app:assembleRelease` — PASS
- APK یونیورسال release با هر چهار ABI ساخته و با `apksigner` و `aapt2` بررسی شده است.

## ساخت محلی

ابتدا dependencyها را با `pnpm install` نصب کنید. برای build اندروید، Android SDK، NDK، JDK 21 و مسیر معتبر `android/local.properties` لازم است. سپس:

```bash
pnpm check
pnpm lint
pnpm test
cd android
./gradlew :app:assembleRelease
```

`android/local.properties` و `android/app/debug.keystore` عمداً از این archive حذف شده‌اند و نباید از محیط build شخص دیگری کپی شوند.

## مرز تحویل

این بسته برای استفاده خصوصی تحویل داده می‌شود. هیچ source code یا این archive در GitHub عمومی BaryoVPN قرار نگرفته است. قبل از هر انتشار عمومی، credentialها، keystoreها، `local.properties`، build output و فایل‌های محیطی باید جداگانه بررسی شوند.
