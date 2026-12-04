#!/usr/bin/env bash
set -euo pipefail

APK=${1:?Usage: verify-apk-release.sh APK VERSION VERSION_CODE CERT_SHA256 ABI}
VERSION=${2:?}
VERSION_CODE=${3:?}
EXPECTED_CERT=${4,,}
EXPECTED_ABI=${5:?}
SDK_BUILD_TOOLS=${ANDROID_BUILD_TOOLS:-${ANDROID_HOME:-$HOME/Android/Sdk}/build-tools/36.0.0}
AAPT2="$SDK_BUILD_TOOLS/aapt2"
APKSIGNER="$SDK_BUILD_TOOLS/apksigner"
ZIPALIGN="$SDK_BUILD_TOOLS/zipalign"

[[ -f "$APK" && -x "$AAPT2" && -x "$APKSIGNER" && -x "$ZIPALIGN" ]] || {
  echo "APK or Android build tools are missing" >&2; exit 2;
}
BADGING=$($AAPT2 dump badging "$APK")
grep -F "package: name='com.app.baryovpnandroid' versionCode='$VERSION_CODE' versionName='$VERSION'" <<<"$BADGING" >/dev/null
grep -F "targetSdkVersion:'36'" <<<"$BADGING" >/dev/null
if [[ "$EXPECTED_ABI" == "universal" ]]; then
  grep -F "native-code: 'arm64-v8a' 'armeabi-v7a' 'x86' 'x86_64'" <<<"$BADGING" >/dev/null
else
  grep -F "native-code: '$EXPECTED_ABI'" <<<"$BADGING" >/dev/null
fi

MANIFEST=$($AAPT2 dump xmltree "$APK" --file AndroidManifest.xml)
if grep -Eq 'android:debuggable\(.*\)=true|android:usesCleartextTraffic\(.*\)=true' <<<"$MANIFEST"; then
  echo "Debuggable or cleartext-enabled release manifest detected" >&2; exit 1
fi
if ! grep -Fq 'android.permission.ACCESS_NETWORK_STATE' <<<"$MANIFEST"; then
  echo "ACCESS_NETWORK_STATE is missing from the merged release manifest" >&2; exit 1
fi

VERIFY=$($APKSIGNER verify --verbose --print-certs "$APK")
grep -F 'Verified using v2 scheme (APK Signature Scheme v2): true' <<<"$VERIFY" >/dev/null
if ! grep -F 'Verified using v3 scheme (APK Signature Scheme v3): true' <<<"$VERIFY" >/dev/null && \
   ! grep -F 'Verified using v3.1 scheme (APK Signature Scheme v3.1): true' <<<"$VERIFY" >/dev/null; then
  echo "APK does not carry v3/v3.1 signing metadata; v2 verification passed." >&2
fi
CERT=$(awk -F': ' '/Signer #1 certificate SHA-256 digest:/{print tolower($2); exit}' <<<"$VERIFY")
[[ "$CERT" == "$EXPECTED_CERT" ]] || { echo "Unexpected signing certificate: $CERT" >&2; exit 1; }
$ZIPALIGN -c -v 4 "$APK" >/dev/null

if unzip -Z1 "$APK" | grep -Eiq '(^|/)([^/]+\.(exe|dll|bat|cmd|sh|ps1)|classes[0-9]*\.jar)$'; then
  echo "Unexpected executable/archive payload found" >&2; exit 1
fi

printf 'OK %s | %s | v%s code %s | cert %s | ABI %s\n' "$APK" "$(sha256sum "$APK" | cut -d' ' -f1)" "$VERSION" "$VERSION_CODE" "$CERT" "$EXPECTED_ABI"
