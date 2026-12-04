# گزارش آماده‌سازی محیط Android و بررسی فنی — Baryo VPN 4.3.7

**محیط اجرا:** Manus Sandbox (Ubuntu 24.04، `x86_64`)  
**وضعیت نهایی:** وابستگی‌های لازم نصب، پروژه بازتولید، بررسی و دو APK (Debug و Release variant) با موفقیت ساخته شدند.

> **هشدار مهم انتشار:** خروجی `release` فعلی از لحاظ Gradle یک *release variant* است، اما با گواهی `CN=Android Debug` امضا شده است. برای نصب آزمایشی/QA مناسب است؛ برای Google Play، انتشار عمومی یا ارتقای نسخهٔ منتشرشده **مناسب نیست**. پیش از انتشار باید keystore و فرایند امضای تولیدی اختصاصی فراهم شود.

## 1. ابزارها و وابستگی‌های نصب‌شده

| مؤلفه | نسخه/مسیر نصب‌شده | علت نیاز |
|---|---|---|
| OpenJDK | `21.0.12.1` | کامپایل Gradle/Kotlin/Java |
| Node.js | `22.13.0` | Expo، Metro و ابزارهای JavaScript |
| pnpm | `9.12.0` از طریق `npx` | دقیقاً مطابق `packageManager` در `package.json` و `pnpm-lock.yaml` |
| Android SDK Command-line Tools | Linux revision `15859902` | `sdkmanager` و ابزارهای خط فرمان |
| Android SDK Platform | API `36` (revision `2`) | `compileSdk` و `targetSdk` پروژه |
| Android SDK Build Tools | `36.0.0` | `aapt2`، `apksigner` و ساخت APK |
| Android Platform Tools | `37.0.1` | `adb` و نصب/عیب‌یابی روی دستگاه |
| Android NDK (side-by-side) | `27.1.12297006` | نسخهٔ موردنیاز زنجیرهٔ React Native/Expo |
| Gradle Wrapper | `8.14.3` | نسخهٔ قفل‌شدهٔ پروژه |
| Android Gradle Plugin / Kotlin | توسط Expo SDK 54: AGP 8.9+ / Kotlin `2.1.20` | زنجیرهٔ native پروژه |

SDK در مسیر `/home/ubuntu/Android/Sdk` نصب شده و `android/local.properties` به همان مسیر اشاره می‌کند. اسکریپت `scripts/android-env.sh` متغیرهای `JAVA_HOME`، `ANDROID_HOME`، `ANDROID_SDK_ROOT`، `ANDROID_NDK_HOME` و `PATH` را تنظیم می‌کند.

### مدیریت بسته‌های JavaScript

`Corepack` همراه Node موجود در Sandbox به‌دلیل کلید امضای قدیمی قادر به دریافت pnpm نبود. به‌جای تغییر lockfile یا استفاده از pnpm سراسری ناسازگار، همهٔ دستورات با `npx --yes pnpm@9.12.0` اجرا شدند. نصب با `--frozen-lockfile` با موفقیت انجام شد و lockfile تغییری نکرد.

## 2. شناخت معماری و الزامات APK

پروژه یک اپ **Expo SDK 54 / React Native 0.81.5** با رابط TypeScript و ماژول native اختصاصی Kotlin است:

```text
Expo Router / React Native UI
        ↓
VpnProvider + parser + encrypted profile management
        ↓
Expo Kotlin module: baryo-vpn-native
        ↓
Android VpnService + foreground service + boot receiver
        ↓
libXray AAR / Xray TUN runtime
```

مشخصات Android نهایی:

| مشخصه | مقدار |
|---|---|
| Application ID | `com.app.baryovpnandroid` |
| نسخه | `4.3.7` (`versionCode 127`) |
| حداقل Android | API 24 |
| Target / Compile SDK | API 36 |
| ABIهای APK یونیورسال | `armeabi-v7a`، `arm64-v8a`، `x86`، `x86_64` |
| موتور VPN | `libXray.aar` نسخهٔ مستندشدهٔ `v26.7.28` |
| صحت موتور native | SHA-256 AAR با مقدار پین‌شدهٔ پروژه تطابق دارد: `541f75dabdc7d867cae973a4355493c2b779de4a5f2e41f384189f718233ae4a` |

`libXray.aar` برای هر چهار ABI یک `libgojni.so` دارد. بنابراین NDK برای سازگاری زنجیرهٔ native React Native نصب شد؛ این ساخت، Xray را از سورس دوباره کامپایل نمی‌کند.

## 3. اعتبارسنجی‌های اجراشده

| بررسی | نتیجه |
|---|---|
| `pnpm install --frozen-lockfile` | موفق؛ ۱۱۶۵ پکیج طبق lockfile نصب شد |
| صحت AAR بومی Xray | موفق؛ checksum پین‌شده تأیید شد |
| `tsc --noEmit` | موفق؛ خطای TypeScript نداشت |
| `vitest run tests/vpn-config.test.ts` | موفق؛ **45 از 45** آزمون گذشت |
| `expo prebuild --platform android --no-install` | موفق؛ پروژهٔ native بازتولید شد |
| `:app:assembleDebug` | موفق؛ 247 task اجرا شد |
| `:app:assembleRelease` | موفق؛ 383 task اجرا شد |
| امضای APK | `apksigner verify` موفق؛ امضای APK Signature Scheme v2 معتبر |
| دستگاه/شبیه‌ساز متصل | هیچ دستگاهی متصل نبود؛ تست runtime، dialog مجوز VPN و TUN روی دستگاه انجام نشده است |

هشدارهای Gradle/Kotlin بیشتر deprecationهای وابستگی‌های Expo/React Native بودند و ساخت را متوقف نکردند. پیش از ارتقا به Gradle 9 باید آن‌ها در به‌روزرسانی SDK/وابستگی‌ها بازبینی شوند.

## 4. خروجی‌های APK

### Release variant (برای QA، با امضای Debug)

| ویژگی | مقدار |
|---|---|
| نام فایل | `app-release.apk` |
| اندازه | `221,637,091` bytes |
| SHA-256 | `dab4cce4d20cd375d3ca10ed4180cf708b5b7027133e17aea0d920754724387b` |
| امضا | APK Signature Scheme v2 معتبر؛ گواهی **Android Debug** (RSA 2048-bit) |
| ABI | `arm64-v8a`، `armeabi-v7a`، `x86`، `x86_64` |

### Debug variant

یک APK دیباگ نیز با موفقیت ساخته شد. این خروجی فقط برای توسعه/رفع خطا مناسب است و در مسیر `android/app/build/outputs/apk/debug/app-debug.apk` قرار دارد.

## 5. یافته‌های فنی و امنیتی

### یافته‌های اولویت‌دار

1. **امضای انتشار هنوز تولیدی نیست — باید پیش از هر توزیع عمومی اصلاح شود.**
   - `buildTypes.release` در `android/app/build.gradle` از `signingConfigs.debug` استفاده می‌کند.
   - یک keystore خصوصی با پشتیبان‌گیری امن بسازید/وارد کنید، مقادیر آن را خارج از Git نگه دارید و release signing را به آن متصل کنید. تغییر application ID یا گم‌کردن کلیدِ امضای تولیدی مسیر ارتقای کاربران را مختل می‌کند.

2. **Cleartext traffic به‌صورت سراسری فعال است.**
   - پلاگین `withAndroidReleaseBuildFixes` مقدار `android:usesCleartextTraffic="true"` را اضافه می‌کند.
   - برای اپ VPN که با تنظیمات کاربر کار می‌کند، این انتخاب باید آگاهانه و مستند باشد. اگر فقط چند مقصد HTTP لازم است، استفاده از `network_security_config` با allowlist دامنه‌ها امن‌تر از فعال‌سازی سراسری است.

3. **مجوزهای پرریسک/وسیع در APK نهایی دیده می‌شوند.**
   - `QUERY_ALL_PACKAGES`، `SYSTEM_ALERT_WINDOW`، `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`، `RECORD_AUDIO`، `CAMERA`، `RECEIVE_BOOT_COMPLETED` و مجوزهای foreground service در APK حضور دارند.
   - بخش مهمی از آن‌ها احتمالاً از وابستگی‌های Expo می‌آیند، نه فقط لیست صریح `app.config.ts`. پیش از Play distribution، هر مجوز را با نیاز واقعی محصول و سیاست‌های Play تطبیق دهید؛ مجوز غیرضروری را با config plugin یا manifest override حذف کنید.

4. **حجم APK یونیورسال بالاست.**
   - وجود چهار ABI و چهار نسخهٔ بزرگ `libgojni.so` از دلایل اصلی حجم است.
   - برای توزیع، Android App Bundle یا APKهای ABI-specific (حداقل `arm64-v8a` و در صورت نیاز `armeabi-v7a`) را ارزیابی کنید تا دانلود کاربران گوشی واقعی بسیار کوچک‌تر شود.

5. **R8/Minify برای release فعال نیست.**
   - `android.enableMinifyInReleaseBuilds` مقدار فعال‌شده ندارد و در نتیجه release بدون minification ساخته می‌شود.
   - پس از افزودن ruleهای لازم برای React Native، Expo و libXray، R8 را در CI فعال و با اتصال VPN/واردسازی پروفایل/استارت مجدد سرویس روی دستگاه آزمایش کنید. این کار اندازه و قابلیت تحلیل معکوس را کاهش می‌دهد، اما نباید بدون تست فعال شود.

### نتایج `pnpm audit --prod`

خروجی registry در زمان بررسی **2 critical، 93 high، 50 moderate و 7 low** advisory گزارش کرد (881 dependency). این تعداد به معنی وجود همان تعداد آسیب‌پذیری مستقل در APK نیست؛ ریشهٔ مخزن هم اپ موبایل و هم ابزار Expo/سرور Node را نگه می‌دارد و audit مسیرهای ابزار build را نیز می‌بیند.

دو مورد critical مستقیم در درخت نصب‌شده:

| پکیج | نسخهٔ مشاهده‌شده | Advisory |
|---|---:|---|
| `shell-quote` | `1.8.3` | [GHSA-w7jw-789q-3m8p](https://github.com/advisories/GHSA-w7jw-789q-3m8p) |
| `tar` | `7.5.2` | [GHSA-23hp-3jrh-7fpw](https://github.com/advisories/GHSA-23hp-3jrh-7fpw) |

همچنین advisoryهای high برای `@trpc/server`، `drizzle-orm`، `axios` و `mysql2` گزارش شد. چون ارتقای خودکار Expo/React Native می‌تواند سازگاری native را بشکند، در این کار هیچ upgrade پرخطری اعمال نشد. ا��دام پیشنهادی: ابتدا `expo install --fix`/ارتقای SDK سازگار، سپس update lockfile در یک branch مجزا، اجرای دوبارهٔ 45 تست و هر دو ساخت APK، و در نهایت بازبینی diff audit.

## 6. ساخت مجدد

از ریشهٔ پروژه:

```bash
source scripts/android-env.sh
./scripts/build-android-debug.sh
./scripts/build-android-release.sh
```

هر دو اسکریپت موارد زیر را به‌صورت تکرارپذیر انجام می‌دهند: بررسی JDK/SDK/NDK، نصب lockfile با pnpm 9.12.0، تأیید checksum موتور Xray، اجرای Expo prebuild و Gradle build. اسکریپت release به‌طور پیش‌فرض `NODE_ENV=production` تنظیم می‌کند؛ اسکریپت debug از `NODE_ENV=development` استفاده می‌کند.

## 7. محدودهٔ بررسی

این بررسی شامل نصب toolchain، بازتولید native project، تحلیل ساختار، آزمون‌های unit/config، ساخت واقعی APK و صحت‌سنجی امضا/manifest/ABI بود. تحلیل پویا روی گوشی و تست ترافیک واقعی VPN انجام نشد، زیرا هیچ دستگاه Android یا emulator متصل نبود. این گزارش جایگزین penetration test یا بررسی سیاست‌های انتشار Google Play نیست.
