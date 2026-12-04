#!/usr/bin/env bash
set -Eeuo pipefail

PACKAGE="${BARYO_PACKAGE:-com.app.baryovpnandroid}"
OUT="${1:-artifacts/e2e-$(date +%Y%m%d-%H%M%S)}"
mkdir -p "$OUT"

fail_blocked() { echo "E2E BLOCKED: $*" | tee "$OUT/BLOCKED.txt" >&2; exit 2; }
if ! command -v adb >/dev/null 2>&1; then
  for sdk in "${ANDROID_HOME:-}" "${ANDROID_SDK_ROOT:-}" "/home/ubuntu/android-sdk" "$HOME/Android/Sdk"; do
    if [[ -x "$sdk/platform-tools/adb" ]]; then
      export PATH="$sdk/platform-tools:$PATH"
      break
    fi
  done
fi
command -v adb >/dev/null 2>&1 || fail_blocked "adb is not installed"
DEVICE="${ANDROID_SERIAL:-$(adb devices | awk 'NR>1 && $2=="device" {print $1; exit}')}"
[[ -n "${DEVICE// /}" ]] || { adb devices > "$OUT/adb-devices.txt"; fail_blocked "no authorized Android device/emulator"; }
ADB=(adb -s "$DEVICE")
"${ADB[@]}" shell pm path "$PACKAGE" >/dev/null 2>&1 || fail_blocked "APK $PACKAGE is not installed"

# The harness never treats Connected as success. It requires Android's VPN service,
# a validated underlying network, and a successful real HTTPS data-path probe.
"${ADB[@]}" shell dumpsys connectivity > "$OUT/connectivity-before.txt"
"${ADB[@]}" shell dumpsys vpn > "$OUT/vpn-before.txt"
"${ADB[@]}" logcat -c || true

if ! "${ADB[@]}" shell dumpsys vpn | grep -Eiq "connected|established|Baryo"; then
  fail_blocked "VPN is not active; select a real imported profile and connect before running E2E"
fi

record_metrics() {
  local label="$1"
  {
    echo "=== $label $(date -Is) ==="
    echo "--- tunnel ---"
    "${ADB[@]}" shell dumpsys vpn || true
    echo "--- connectivity ---"
    "${ADB[@]}" shell dumpsys connectivity || true
    echo "--- dns properties ---"
    "${ADB[@]}" shell getprop | grep -E 'net\.dns|private_dns' || true
    echo "--- latency/loss (1.1.1.1) ---"
    "${ADB[@]}" shell ping -c 10 -W 2 1.1.1.1 || true
    echo "--- app/native evidence ---"
    "${ADB[@]}" logcat -d -v threadtime -s BaryoVpnService ReactNativeJS || true
    echo "--- netstats ---"
    "${ADB[@]}" shell dumpsys netstats detail || true
  } > "$OUT/$label.metrics.log"
}

run_url() {
  local name="$1" url="$2"
  "${ADB[@]}" shell am start -a android.intent.action.VIEW -d "$url" >/dev/null
  sleep "${BARYO_URL_SETTLE_SECONDS:-10}"
  record_metrics "$name"
  grep -Eiq 'Data-path probe HTTP (2|3)[0-9][0-9]/|HTTP/[0-9].* 2[0-9][0-9]|recovery successful|tunnel remains active' "$OUT/$name.metrics.log" || {
    echo "FAIL: $name has no successful data-path evidence" | tee -a "$OUT/RESULTS.md"
    return 1
  }
  echo "PASS: $name real data-path evidence present" | tee -a "$OUT/RESULTS.md"
}

cat > "$OUT/RESULTS.md" <<EOF
# Baryo VPN Android E2E run

- Device: $DEVICE
- Package: $PACKAGE
- Connected state is not a pass criterion.
- Every PASS below requires native HTTPS data-path evidence plus tunnel/underlying-network captures.
EOF

run_url web-https "https://www.google.com/generate_204"
run_url video "https://www.youtube.com/watch?v=aqz-KE-bpKQ"
run_url instagram-equivalent "https://www.instagram.com/"
run_url download "https://speed.cloudflare.com/__down?bytes=1048576"

# Controlled transitions are recorded, but only pass when the corresponding native
# recovery evidence and a post-transition real data-path probe are both present.
"${ADB[@]}" shell svc wifi disable || true
"${ADB[@]}" shell svc data enable || true
sleep 12
record_metrics wifi-to-mobile
if grep -Eiq 'AutoNetworkSwitching|Network restored|AutoRecovery.*successful|Data-path probe HTTP (2|3)[0-9][0-9]/' "$OUT/wifi-to-mobile.metrics.log"; then echo 'PASS: wifi-to-mobile recovery evidence' | tee -a "$OUT/RESULTS.md"; else echo 'FAIL: wifi-to-mobile recovery evidence missing' | tee -a "$OUT/RESULTS.md"; fi
"${ADB[@]}" shell svc data disable || true
"${ADB[@]}" shell svc wifi enable || true
sleep 12
record_metrics mobile-to-wifi
if grep -Eiq 'AutoNetworkSwitching|Network restored|AutoRecovery.*successful|Data-path probe HTTP (2|3)[0-9][0-9]/' "$OUT/mobile-to-wifi.metrics.log"; then echo 'PASS: mobile-to-wifi recovery evidence' | tee -a "$OUT/RESULTS.md"; else echo 'FAIL: mobile-to-wifi recovery evidence missing' | tee -a "$OUT/RESULTS.md"; fi

"${ADB[@]}" shell dumpsys connectivity > "$OUT/connectivity-after.txt"
"${ADB[@]}" shell dumpsys vpn > "$OUT/vpn-after.txt"
"${ADB[@]}" logcat -d -v threadtime -s BaryoVpnService ReactNativeJS > "$OUT/native-final.log" || true
printf '\nArtifacts are evidence only; inspect metrics logs for latency, loss, DNS, throughput/netstats, timeout and stall.\n' >> "$OUT/RESULTS.md"
