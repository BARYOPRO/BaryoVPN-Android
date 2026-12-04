# گزارش اصلاح Import و Refresh Subscription

**وضعیت:** تکمیل و اعتبارسنجی‌شده  
**تاریخ:** ۲۴ سپتامبر ۲۰۲۶  
**نویسنده:** Manus AI

## نتیجه

رفتار Import و Refresh برای اشتراک‌هایی که چند کانفیگ دارند مقاوم شد. هر URI، outbound در Xray JSON، و proxy در Clash/Mihomo YAML مستقل ارزیابی می‌شود. یک entry خراب دیگر باعث شکست entryهای معتبر همان Subscription نمی‌شود. اگر دست‌کم یک profile معتبر وجود داشته باشد، فقط همان profileهای معتبر ذخیره می‌شوند. اگر هیچ profile معتبری باقی نماند، Subscription جدید ساخته نمی‌شود و refresh نیز snapshot سالم قبلی را نگه می‌دارد.

> **Import موفق به معنی اتصال موفق نیست.** تمام profileهای تازه‌واردشده با برچسب **`Imported · Not tested`** نمایش داده می‌شوند. کاربر می‌تواند بعداً با **Test server** یا **Ping all** تست اتصال اختیاری را اجرا کند.

## رفتار پیاده‌سازی‌شده

Parser اکنون نتیجهٔ ساخت‌یافته‌ای برمی‌گرداند که شامل `importedCount`، `skippedCount`، `duplicateCount`، `unsupportedCount`، `invalidCount`، `totalCount` و `skippedReasons` است. هر دلیل skip یکی از مقادیر دقیق زیر است: **unsupported protocol**، **invalid URI**، **missing host**، **invalid port**، **missing UUID/password**، **invalid JSON/YAML**، **duplicate profile** و **profile limit exceeded**.

برای Import دستی، نتیجهٔ موفق شمارش import و skip را نشان می‌دهد و یک بخش بازشونده برای دیدن دلیل تک‌تک skipها دارد. صفحهٔ افزودن یا ویرایش Subscription نیز همین نتیجه را برای import و refresh نمایش می‌دهد. در صفحهٔ Servers، refresh دستی شمارش‌های روشن را نشان می‌دهد و امکان باز کردن دلایل skip را دارد.

در refresh، payload ابتدا کامل parse می‌شود. replacement فقط وقتی آغاز می‌شود که حداقل یک profile معتبر موجود باشد. ذخیره‌سازی secure payloadهای جدید پیش از commit شدن metadata انجام می‌شود. اگر ذخیره‌سازی یا commit شکست بخورد، secretهای مرحله‌ای rollback می‌شوند. وقتی payload جدید کاملاً نامعتبر، خالی، timeout شده یا با خطای HTTP دریافت شود، profileهای قبلی باقی می‌مانند و `lastError` برای منبع ثبت می‌شود. نتیجهٔ موفق آخر نیز در `lastImportResult` منبع ذخیره می‌شود تا نتیجه و دلایل skip پس از refresh در دسترس بمانند.

## شمارش دقیق سناریوهای Regression

جدول زیر **خروجی دقیق payloadهای regression اجراشده** است. این اعداد به data واقعی یک provider ناشناس تعمیم داده نمی‌شوند؛ در اجرای واقعی، UI همان شمارش را از payload همان provider نمایش می‌دهد.

| سناریو | Imported | Skipped | دلیل‌های ثبت‌شده |
|---|---:|---:|---|
| شش پروتکل URI معتبر: VLESS، VMess، Trojan، Shadowsocks، SOCKS5 و HTTP | 6 | 0 | ندارد |
| دو URI معتبر و یک VLESS با UUID نامعتبر | 2 | 1 | 1 × missing UUID/password |
| payload کاملاً خراب با VLESS UUID نامعتبر و Trojan بدون password | 0 | 2 | 2 × missing UUID/password |
| دو URI معتبر و یک scheme پشتیبانی‌نشده | 2 | 1 | 1 × unsupported protocol |
| دو URI یکتا و یک URI تکراری | 2 | 1 | 1 × duplicate profile |
| 5,001 URI معتبر | 5,000 | 1 | 1 × profile limit exceeded |
| Base64 URI list با دو URI معتبر و یک متن نامعتبر | 2 | 1 | 1 × invalid URI |
| Xray JSON با یک outbound معتبر، یک port نامعتبر و یک protocol unsupported | 1 | 2 | 1 × invalid port؛ 1 × unsupported protocol |
| Clash/Mihomo YAML با یک proxy معتبر، یک host گم‌شده و یک protocol unsupported | 1 | 2 | 1 × missing host؛ 1 × unsupported protocol |
| payload خالی | 0 | 0 | Subscription با پیام «empty response» رد می‌شود |
| JSON ناقص یا YAML ناقص | 0 | 1 | 1 × invalid JSON/YAML |
| refresh ناقص بدون profile معتبر | 0 | 2 | 1 × unsupported protocol؛ 1 × missing UUID/password؛ snapshot قبلی حفظ می‌شود |

## پوشش تست و اعتبارسنجی

یک فایل regression جدید ۱۵ تست دارد. این فایل همهٔ parserهای درخواستی را پوشش می‌دهد: VLESS، VMess، Trojan، Shadowsocks، SOCKS5، HTTP، Base64 URI list، Xray JSON، و Clash/Mihomo YAML. همچنین همهٔ حالت‌های معتبر، خرابِ ترکیبی، کاملاً خراب، unsupported، duplicate، payload خالی، JSON/YAML ناقص، HTTP error، timeout، refresh ناقص، و حفظ snapshot قبلی بررسی شده‌اند.

کل suite با **۶۶ تست موفق از ۶۶ تست** اجرا شد. این مجموعه شامل یک تست persistence-level است که ثابت می‌کند refresh کاملاً نامعتبر، metadata و secure outbound آخرین snapshot سالم را تغییر نمی‌دهد. TypeScript typecheck و Expo lint نیز بدون خطا اجرا شدند. محیط اجرا Android SDK، `adb` و device/emulator متصل نداشت؛ بنابراین تست واقعی import/refresh روی Android در این محیط قابل اجرا نبود. منطق Android-facing از طریق typecheck و regression tests اعتبارسنجی شده است، اما جایگزین اجرای روی دستگاه نیست.

## فایل‌های اصلی تغییرکرده

تغییرات parser و fetch در `lib/vpn/subscriptions.ts` و اعتبارسنجی fieldهای parser در `lib/vpn/parser.ts` انجام شده است. قرارداد type و نتیجهٔ ذخیره‌شونده در `lib/vpn/types.ts` قرار دارد. commit اتمیک و rollback snapshot در `lib/vpn/store.ts` پیاده‌سازی شده است. مسیرهای provider و refresh در `lib/vpn/VpnProvider.tsx` به نتیجهٔ ساخت‌یافته متصل شده‌اند. نمایش نتیجه در `app/import.tsx`، `app/subscription.tsx` و `app/(tabs)/servers.tsx` افزوده شده است. تست‌های جدید در `tests/subscription-import.test.ts` و `tests/subscription-snapshot.test.ts` قرار دارند.[1] [2] [3] [4]

## References

[1]: file:///home/ubuntu/work/baryovpn/lib/vpn/subscriptions.ts "Resilient subscription parser and HTTP fetch implementation"
[2]: file:///home/ubuntu/work/baryovpn/lib/vpn/store.ts "Atomic subscription snapshot replacement implementation"
[3]: file:///home/ubuntu/work/baryovpn/tests/subscription-import.test.ts "Subscription import and refresh regression test suite"
[4]: file:///home/ubuntu/work/baryovpn/tests/subscription-snapshot.test.ts "Storage-level subscription snapshot preservation test"
