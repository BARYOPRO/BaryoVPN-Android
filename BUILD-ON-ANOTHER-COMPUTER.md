# BaryoVPN portable release build

این بسته برای build روی سیستم دیگر آماده شده و keystore، alias و credentialهای signing داخل `private-signing/` قرار دارد. این پوشه خصوصی است و نباید در GitHub عمومی آپلود شود.

## نکته مهم درباره C++/NDK

سورس اپلیکیشن نمی‌تواند Android SDK/NDK و ابزارهای native را داخل ZIP حدود 260MB جا بدهد. نصب C++ از Android Studio معمولاً همان NDK/CMake است، نه یک فایل گمشده از سورس. این نصب فقط یک‌بار روی هر کامپیوتر لازم است.

نسخه‌های تست‌شده این پروژه:

- Java 21
- Android SDK Platform 36
- Android Build Tools 36.0.0
- Android NDK 27.1.12297006
- CMake 3.22.1
- Node.js 20+
- pnpm 9.12.0+

## نصب ابزارها روی Ubuntu/Debian

مسیر SDK را در متغیر `ANDROID_HOME` تنظیم کنید و سپس ابزارها را نصب کنید:

```bash
export ANDROID_HOME="$HOME/Android/Sdk"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
sdkmanager --licenses
sdkmanager \
  "platform-tools" \
  "platforms;android-36" \
  "build-tools;36.0.0" \
  "ndk;27.1.12297006" \
  "cmake;3.22.1"
```

اگر SDK در مسیر دیگری است فقط `ANDROID_HOME` را تغییر دهید. اسکریپت build دیگر مسیر `/home/ubuntu/Android/Sdk` را hardcode نمی‌کند و SDK را از همین متغیر یا مسیرهای استاندارد پیدا می‌کند.

## Build تمیز

بعد از Extract کردن ZIP، از ریشه پروژه اجرا کنید:

```bash
corepack enable
corepack prepare pnpm@9.12.0 --activate
pnpm install --frozen-lockfile
pnpm release:check
bash scripts/build-android-release.sh
```

اسکریپت build به‌صورت خودکار `private-signing/build-signing.env` را load می‌کند و از `private-signing/baryovpn-release.keystore` استفاده می‌کند. نیازی به حدس‌زدن password یا alias نیست.

APKها در این مسیر ساخته می‌شوند:

```text
android/release-apks/
```

## اگر Android Studio دوباره C++ خواست

از SDK Manager دقیقاً این دو مورد را نصب کنید و منتظر پایان کامل نصب بمانید:

- NDK 27.1.12297006
- CMake 3.22.1

بعد مسیرها را بررسی کنید:

```bash
ls "$ANDROID_HOME/ndk/27.1.12297006/source.properties"
ls "$ANDROID_HOME/cmake/3.22.1/bin/cmake"
```

## بررسی keystore

برای اطمینان از سالم‌بودن keystore:

```bash
keytool -list -v \
  -keystore private-signing/baryovpn-release.keystore \
  -storepass android \
  -alias androiddebugkey
```

certificate مورد انتظار:

```text
e40e3f3341d6e196aef497a4049a085f9adc5930489de3b37007d4d6e602d947
```

هرگز keystore را با Android Studio دوباره Generate نکنید و آن را replace نکنید؛ این کار باعث `signature mismatch` و نیاز به حذف نسخه نصب‌شده می‌شود.
