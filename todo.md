# Project TODO

- [x] Replace the template screens with Baryo VPN Android navigation and portrait-first design.
- [x] Add Baryo VPN color tokens, theme switching, and accessibility-aware status components.
- [x] Implement VLESS, VMess, Trojan, Shadowsocks URI parsing and Xray outbound JSON import validation.
- [x] Add Clipboard import, JSON document import, manual paste, and safe import error reporting.
- [x] Store profile metadata locally and Xray outbound secrets in Android secure storage.
- [x] Implement multi-server list, selection, rename, delete, default server, and TCP endpoint test.
- [x] Create Android Kotlin bridge for VPN permission, service state, secure log events, and statistics events.
- [x] Create Android VpnService that establishes the Android TUN interface and passes its file descriptor to libXray.
- [x] Add libXray/Xray-core build integration and native config validation/start/stop implementation.
- [x] Add actual VPN/SOCKS modes, DNS/IPv6/MTU configuration, auto-reconnect, and Start on Boot receiver.
- [x] Add connection dashboard with real status, session timer, ping, traffic statistics, and sanitised logs.
- [x] Add native test coverage, TypeScript tests, lint/type checks, and Android build documentation.
- [x] Generate Baryo VPN icon and update all Android/Expo branding assets.
- [x] Build and validate the Android project; document any device-only validation steps.
- [x] Fix Android launch flow that can remain on the splash screen after installing the debug APK.
- [x] Make initialization resilient to unavailable native modules, storage failures, and long-running startup work.
- [x] Improve first-run guidance, loading feedback, and recovery actions across the Android interface.
- [x] Rebuild, install-validate, and deliver refreshed Android APK and source archive.
- [x] Add named Subscription sources with secure local URL storage and separate profile groups.
- [x] Support common plaintext, Base64, Xray JSON, sing-box JSON and Clash/Clash Meta proxy-provider Subscription payloads.
- [x] Add manual Subscription refresh with safe failure reporting and no automatic background network traffic.
- [x] Add Subscription group UI with rename, refresh, delete, source health and profile count.
- [x] Add advanced, real Xray/Android settings for DNS strategy, Android bypass, UDP, FakeDNS, Mux and routing domain strategy.
- [x] Test Subscription normalization and advanced config generation, then rebuild and deliver a new release APK/source archive.
- [x] Fix Android Keystore encryption failure caused by caller-provided AES-GCM IV during Import and Subscription save.
- [x] Add regression coverage for secure payload encryption/decryption and legacy encrypted-value recovery through Android release compilation and secure-store code-path review.
- [x] Redesign the Home connection control as a large circular Start/Stop button with a real connecting animation.
- [x] Rebuild and deliver a corrected Android release APK and source archive.
- [x] Fix libXray request schema causing unsupported apiVersion on real Start and Test operations.
- [x] Validate the corrected Invoke request against libXray v26.7.28: testXray, runXrayFromJson and stopXray all returned success through API v1.
- [x] Rebuild and deliver an APK that can execute real Start and Test operations.
- [x] Implement TUN-wide protected DNS capture, IPv6 containment, compatibility defaults and packet sniffing to address partial Android app traffic through the proxy.
- [x] Harden TUN routing, DNS, IPv6 handling, socket protection, and reconnect behavior with bounded 2–32 second retry backoff.
- [x] Add practical network controls wired to actual Android/Xray behavior: primary/fallback DNS, compatibility/full dual-stack mode, IPv6 handling and MTU presets.
- [x] Build and validate a Universal APK containing `arm64-v8a` and `armeabi-v7a` native libraries plus the embedded JS bundle.
- [ ] Device-validate sustained YouTube and Instagram playback with the affected Subscription profiles and capture sanitized Activity logs if a profile-specific failure remains.
- [x] Extend standard Xray import support: TCP/raw, mKCP/UDP, WebSocket, gRPC, XHTTP, HTTPUpgrade, SOCKS5 and HTTP; reject removed legacy transports with clear compatibility errors.
- [x] Add 11 transport/import regression tests, validate SOCKS, HTTP/TLS and VLESS gRPC/TLS directly against libXray v26.7.28, and build a refreshed Universal APK.
- [x] Fix foreground VPN lifecycle: `stopWithTask=false`, sticky encrypted active configuration, explicit task-removal handling and optional user-approved Android battery-optimization exemption.
- [x] Make latency probing non-blocking: Start validates configuration only, while unavailable Ping results no longer throw or prevent a profile from connecting.
- [x] Add three lifecycle regression tests, pass all 14 tests, rebuild a Universal APK and document Android background battery controls.
- [ ] Device-validate that the affected phone retains the VPN while Baryo is backgrounded and after it is removed from Recents; enable the optional Background reliability approval if the OEM still terminates foreground services.
- [x] Fix the all-profiles connection regression: DNS port-53 routing now always targets a real `dns-out` outbound, and the invalid `baryo-dns` inbound rule was removed.
- [x] Add direct libXray Start validation: the generated default proxy config passes `testXray`, `runXrayFromJson` and `stopXray` against official libXray v26.7.28.
- [x] Pass all 14 regression tests and Android release compilation, then build a recovered Universal APK.
- [x] Diagnose Instagram/YouTube partial traffic with controlled DNS, HTTPS/TCP, UDP/QUIC and IPv6 compatibility checks.
- [x] Add a validated QUIC video fallback: block only device-side UDP/443 when selected, making affected apps retry HTTPS/TCP while retaining other UDP and proxy transport traffic.
- [x] Validate the compatibility config directly with libXray v26.7.28, pass all 14 regression tests and build a Universal APK for limited device verification.
- [ ] Device-test Instagram and YouTube with default TCP fallback first, then switch QUIC video fallback to Auto only if the specific network and server support HTTP/3 reliably.
- [x] Add real Xray/Android performance controls while preserving the working System DNS strategy: cache, parallel DNS, route-only sniffing, local-network bypass, idle policy and QUIC fallback.
- [x] Reorganize Settings into compact Network, Transport and System categories with plain-language guidance for DNS/IP, performance and protections.
- [x] Add configuration regression assertions, validate generated configs through testXray/runXrayFromJson/stopXray and build a refreshed Universal APK/source archive.
- [ ] Device-validate the working `System` IP query strategy, Smart DNS cache and the new settings categories with the user’s current server.
- [x] Add an About Baryo VPN screen with product purpose, Baryo VPN Team attribution, 2026 production year and copyright notice.
- [x] Explain Android VPN permission, local configuration handling, no-telemetry behavior and the trusted-server boundary without unsupported security claims.
- [x] Add an accessible Settings → System entry, pass TypeScript/14 regression tests and build a refreshed Universal APK/source archive.
- [x] Add version 1.0.1 and release date 2026-08-26 to About, sourced from application metadata and documented for update on every future delivery.
- [x] Add the writer contact email BaryoFarzian@gmail.com to About with an accessible mail link.
- [x] Validate Expo metadata, pass TypeScript/14 regression tests and build a refreshed Universal APK/source archive.
- [x] Redesign Home as a professional live connection dashboard with only Xray-reported session counters, rates, selected server, active routing and operational shortcuts.
- [x] Add a dedicated advanced Proxy tab with real SOCKS5 `127.0.0.1:10808` and HTTP `127.0.0.1:8080` listeners, copy actions, local-only safety, runtime state and Telegram guidance.
- [x] Wire Proxy mode to Xray/Android behavior, validate dual local inbounds through libXray test/start/stop, pass 15 regression tests and build Universal v1.1.0/source archive.
- [ ] Device-validate Local Proxy mode in Telegram on the user’s phone; if loopback is inaccessible on that Android build, continue using Device VPN mode rather than misrepresenting compatibility.

- [x] Add advanced Sniffing controls with Route-only and protocol selection wired to Xray inbound sniffing.
- [x] Add FakeDNS pool/query controls with safe defaults and explicit IPv4/IPv6 behavior.
- [x] Add validated Fragment settings for supported outbound stream transports, with warnings when a transport does not support them.
- [x] Implement Android per-app VPN routing using real package names, allowlist/blocklist mode, persistence, and safe reconnect behavior.
- [x] Add UI sections, migrations, regression tests, direct libXray validation and a Universal APK/source archive for these capabilities.


- [x] Expand Per-App VPN discovery beyond launcher apps to installed user and system packages, with native package enumeration, search, filters and real package routing.
- [ ] Measure and remove any app-side throughput bottleneck in TUN/Xray path; do not add artificial speed claims or limits.
- [x] Add native/config regression tests for full app discovery and throughput-safe settings, then build and package a Universal APK/source archive.


- [x] Update About with current supported protocols, transports, Device VPN and Local Proxy modes, and advanced routing features.
- [x] Keep version, release date, copyright and BaryoFarzian@gmail.com synchronized in About, then validate and build refreshed Universal APK/source archive for v1.2.0.

## Profile Backup & Network Rules

- [x] Define a versioned encrypted backup format for profiles, settings, and network policy without exposing secrets.
- [x] Add password-based encrypted export and password-protected import with validation and safe failure messages.
- [x] Add Android share/save flow for backup files and allow full-library export.
- [x] Add per-profile network policy: all networks, Wi-Fi only, mobile data only, and manual/offline.
- [x] Wire network policy to Android connectivity state and VpnService start/reconnect behavior without fake status.
- [x] Add UI, migration-safe persistence, TypeScript/regression validation, and Universal APK/source delivery.

## UX bug fixes and export redesign

- [x] Make the server three-dot action menu dismiss on outside tap and Android back.
- [x] Ensure Import opens file selection first and requests no password unless an encrypted backup file is selected.
- [x] Support ordinary unencrypted export by default and optional password encryption only when explicitly chosen.
- [x] Add a pre-export profile/network-policy selection flow for All networks, Wi-Fi only, mobile data only, and Manual.
- [x] Remove duplicated Encrypted profile backup entry from Settings.
- [x] Add regression coverage for menu dismissal and Import/Export branches through TypeScript/regression validation, then build and deliver refreshed Universal APK/source.

## Source-preserving imports and Connection Presets

- [x] Preserve named Subscription groups and their profile memberships through Backup export/import; keep manual profiles separate.
- [x] Restore subscription metadata and encrypted URLs without exposing secrets or merging unrelated sources.
- [x] Add real Connection Presets for Compatibility, Balanced, and Performance using existing Xray/Android settings.
- [x] Persist the selected preset, show its active values, and apply it to the next real VPN connection.
- [x] Add regression validation, build Universal APK/source, and deliver both files at the end.

## Connection animation, Ping and Subscription menu fixes

- [x] Stop Start/Connecting ring flicker by making the animation lifecycle stable and state-driven.
- [x] Make every Subscription three-dot menu dismiss on outside tap and Android Back.
- [x] Replace misleading Ping completion text with clear reachable/unreachable/latency-unavailable states.
- [x] Add regression coverage through TypeScript/regression validation, build Universal APK, package complete source, and deliver both files.


- [x] Update About metadata and supported protocol list for the next release.
- [x] Remove the remaining Start/Connecting ring flicker at its render/lifecycle root and add deterministic regression coverage.
- [x] Add useful real settings improvements, run tests, build Universal APK, package complete source, and deliver both files.


- [x] Research the public SlipNet configuration format and identify whether an authorized parser/runtime path exists.
- [x] Analyze the provided `slipnet-enc://` samples without logging or exposing encrypted payloads.
- [x] Add SlipNet compatibility detection with a precise runtime boundary; encrypted SlipNet links are rejected rather than falsely executed by Xray.
- [x] Run regression tests, build Universal APK, package complete source, and deliver both files.

## Real SlipNet runtime integration

- [x] Close the incomplete SlipNet experiment without shipping an unsupported runtime.
- [x] Remove the opaque SlipNet profile model, secure payload storage, dedicated section, and Home handoff so no false capability remains.
- [x] Preserve the research as historical context only; no SlipNet runtime is included in Baryo VPN 1.8.1.
- [x] Add a clear generic unsupported-import behavior and regression coverage.

## Delivery packaging for v1.8.0

- [x] Verify the v1.8.0 Universal APK is the current release output.
- [x] Package the complete source archive without node_modules, build caches, or generated secrets.
- [x] Compute SHA-256 checksums and attach both APK and Source files to the final delivery.


## Remove incomplete SlipNet integration

- [x] Remove SlipNet protocol and kind from shared profile models and parser.
- [x] Remove SlipNet payload handling from secure storage and backup restore paths.
- [x] Remove SlipNet tab, navigation entry, Home handoff text, and SlipNet-specific actions.
- [x] Remove SlipNet-only regression tests and restore generic unsupported-format regression coverage.
- [x] Rebuild and validate Universal APK, package clean Source, compute checksums, and deliver both files.


## Kill Switch, notifications and management UX

- [x] Add an in-app Kill Switch policy passed to Android VpnService, keeping a blocking TUN during unexpected core failure with safe disabled/default behavior.
- [x] Add modern visual result Modals and native foreground-service status actions without exposing secrets.
- [x] Diagnose and fix profile deletion persistence, subscription profile deletion, and selected/default profile cleanup.
- [x] Replace profile management Alerts with dismissible modern Modals for delete, edit, and errors.
- [x] Load the actual encrypted Subscription source URL into profile/source edit and preserve it on save.
- [x] Add regression tests, build Universal APK, package clean Source, and deliver both files.


## Baryo VPN 2.0 major release

- [x] Add real profile health dashboard with last test, latency history, failure reason, and per-source health summary.
- [x] Add import deduplication by supported profile endpoint identity and keep duplicate entries out of the library.
- [x] Keep the existing real connection policy controls, reconnect behavior and Kill Switch status clear in the 2.0 dashboard.
- [x] Add protocol/transport detail visibility without exposing credentials through Home routing summaries and About.
- [ ] Improve activity logs with filtering, copy-safe export, and actionable failure explanations.
- [x] Keep modern in-app result Modals and native foreground status notifications for connection/import/refresh feedback.
- [x] Rewrite About for version 2.0 with supported protocols, architecture, privacy boundaries, security limits, author contact, and release history.
- [x] Add final 2.0 regression tests, rebuild Universal APK, package clean Source, compute checksums, and deliver both files.


## Servers tabs, Ping all and Activity 2.1 improvements

- [x] Add a dedicated active tab for Manual profiles and each named Subscription source; never render all groups at once.
- [x] Sort profiles within the active category by measured latency, placing reachable/low-latency profiles first while keeping untested entries visible.
- [x] Add real Ping all for the active category with progress, cancellation-safe state, and per-profile results.
- [x] Upgrade Activity with level filters, summary counts, precise timestamps, clear failure categories, and copy-safe sanitised export.
- [x] Add regression tests, rebuild Universal APK, package clean Source, compute checksums, and deliver both files.


## DNS, IPv6, TLS and QR security upgrade

- [x] Add real DNS resolver routing and a visible leak-protection policy for Device VPN mode.
- [x] Add Custom DNS settings with safe defaults and explicit System fallback behavior.
- [x] Add DoH and DoT resolver modes wired to Xray DNS configuration with endpoint fields.
- [x] Add IPv6 strategy controls and explicit IPv6 leak containment rules in the generated Xray/TUN policy.
- [x] Add Certificate Validation and minimum TLS version controls while preserving secure defaults.
- [x] Add professional QR import for supported links/configurations without saving or uploading camera images.
- [x] Add regression tests, rebuild Universal APK, package clean Source, compute checksums, and deliver both files.


## Import modal, performance and About polish

- [x] Replace the remaining native network/import result dialog with a consistent modern dismissible Modal.
- [x] Reduce avoidable rerenders and repeated work in VPN context, Servers, and Import flows without removing features.
- [x] Refresh About visual hierarchy, release metadata, supported features, privacy boundaries, and architecture presentation.
- [x] Add regression coverage, rebuild Universal APK, package clean Source, compute checksums, and deliver both files.


## Start on boot, lifecycle and UI reliability

- [x] Audit Android BootReceiver, manifest intent filters, exported flags, and persisted startup payload.
- [x] Fix Start on boot enable/disable state and prevent boot-time crashes or stale configuration starts.
- [x] Harden VPN service start/stop lifecycle, notification channel actions, and reconnect behavior across Android versions.
- [x] Improve Start on boot settings UI with device-compatibility status and actionable battery/autostart guidance.
- [x] Refresh the affected settings/dashboard UI without removing existing VPN, DNS, routing, backup, or security features.
- [x] Add regression tests, rebuild Universal APK, package clean Source, compute checksums, and deliver both files.


## Device compatibility diagnostics

- [x] Add native diagnostics for manufacturer/model, Android API, VPN approval, notification permission, battery optimization and persisted Start on boot readiness.
- [x] Add manufacturer-specific guidance for Xiaomi, Huawei, Samsung, Oppo/Realme, OnePlus, Google and generic Android.
- [x] Add a modern Device Compatibility screen with refresh, status cards and actionable settings links.
- [x] Link the screen from Settings without removing existing controls.
- [x] Add regression tests, rebuild Universal APK, package clean Source, compute checksums, and deliver both files.


## Accurate session traffic and Uplink

- [x] Audit native byte counters and Home metric derivation for stale-profile leakage.
- [x] Make traffic counters session-scoped, reset on stop/profile change, and zero when no live VPN session exists.
- [x] Add real Uplink state derived from byte deltas with Active, Idle and No traffic states.
- [x] Show precise source, sampling time and unknown state in Home instead of misleading values.
- [x] Add regression tests, rebuild Universal APK, package clean Source, compute checksums, and deliver both files.


## Connection stability and truthful health

- [x] Audit native Xray lifecycle, TUN readiness, status polling, Test flow, and reconnect scheduling.
- [x] Keep Connected tied to successful TUN establishment and Xray start response; Test remains separate from Connect.
- [x] Add bounded recovery with five exponential-backoff attempts and a clear stopped state instead of an endless reconnect loop.
- [x] Reset stale traffic and health state on failed starts, profile changes, and disconnects.
- [x] Update Home status/Uplink copy so zero traffic is shown as idle/no traffic, never as healthy active traffic.
- [x] Add regression tests, rebuild Universal APK, package clean Source, compute checksums, and deliver both files.


## Subscription traffic path and HTTP/HTTPS reliability

- [x] Audit subscription normalization, selected outbound JSON, DNS routing, TUN routes, TLS/SNI and transport fields end to end.
- [x] Preserve secure certificate validation while correcting the Subscription probe/runtime path.
- [x] Add real HTTP and HTTPS connectivity probes with timeout through the libXray test path and return scheme-labelled results.
- [x] Improve per-profile failure reporting so unsupported or malformed subscription fields are not silently accepted.
- [x] Add regression tests, rebuild Universal APK, package clean Source, compute checksums, and deliver both files.


## VLESS upgrade, Auto Optimize and version cleanup

- [x] Remove Uplink from Home, native status models, counters display, tests, and documentation.
- [x] Remove the added HTTP/HTTPS probe path that is not part of the normal connection flow.
- [x] Upgrade VLESS parsing and UI visibility for Reality/TLS/SNI/ALPN/fingerprint/flow and supported transports.
- [x] Add automatic optimization that selects conservative MTU, QUIC/UDP, Mux, DNS and transport-safe settings without fabricating throughput.
- [x] Centralize release metadata so Home/About/build all show the same version.
- [x] Add regression tests, rebuild Universal APK, package clean Source, compute checksums, and deliver both files.

## Release metadata consistency

- [x] Identify and correct any mismatch between Android APK versionName, Expo metadata, native build artifacts, and all in-app version labels.
- [x] Verify the installed Universal APK reports 2.8.0, package corrected Source/checksums, and deliver both files.

## Profile persistence and YouTube-only compatibility

- [x] Persist the selected profile and its Subscription category across full app restarts without falling back to another profile.
- [x] Investigate YouTube-only transport/DNS/QUIC behavior and apply no global change that could affect the working Instagram route.
- [x] Add regression coverage, rebuild Universal APK, package Source/checksums, and deliver both files.

## Installable patch delivery

- [x] Increase the release to 2.8.1 / versionCode 29 so the fixed APK installs as an update over 2.8.0.
- [x] Build, verify, package and deliver the new Universal APK and matching Source archive.

## Subscription refresh selection stability

- [x] Preserve the current selected Subscription and a valid replacement profile through refresh/import/edit operations; never fall back to Manual unless that source no longer exists.
- [x] Add regression coverage, rebuild an installable Universal APK, package Source/checksums, and deliver both files.

## Subscription tab stability during Ping and results

- [x] Keep the user-selected Subscription tab unchanged through Ping/Test, refresh feedback, and result Modal lifecycle; only explicit tab selection or source removal may change it.
- [x] Add regression coverage, build an installable Universal APK, package Source/checksums, and deliver both files.

## Connected profile tab, startup destination and theme responsiveness

- [x] On entering Servers, show the connected profile's Subscription/Manual tab only while the VPN is actively connected; preserve ordinary browsing otherwise.
- [x] Add a persisted Settings control for the app's startup destination after a full relaunch.
- [x] Reduce unnecessary state propagation during manual theme changes and add regression coverage.
- [x] Build an installable Universal APK, package Source/checksums, and deliver both files.

## Multi-engine configuration support

- [x] Audit and expand executable Subscription normalization for v2rayN, Shadowrocket, Clash Meta, sing-box, SIP008 and Shadowsocks 2022 formats.
- [x] Upgrade VLESS compatibility for documented Reality/TLS/flow/ALPN/fingerprint/XHTTP/HTTP2/WS early-data variants accepted by the installed Xray runtime.
- [x] Integrate an optional sing-box runtime for Hysteria2, TUIC and AnyTLS with one shared Android VPN ownership controller to prevent TUN, DNS, notification and Kill Switch conflicts.
- [x] Add profile engine visibility, safe import errors and lifecycle/regression validation with no fake connection state.
- [x] Build an installable Universal APK, package matching Source/checksums, and deliver both files.

## sing-box testing and engine visibility

- [x] Add real native sing-box profile validation/latency measurement that never reports a fabricated successful Ping.
- [x] Display a clear Xray or sing-box engine badge in server rows without exposing profile credentials.
- [x] Add lifecycle and parser regression coverage, build an installable Universal APK, package Source/checksums, and deliver both files.

## Professional profile intelligence and resilience

- [x] Add Smart Engine Selector that determines the executable runtime from parsed protocol/config fields and refuses ambiguous profiles instead of guessing.
- [x] Add Profile Capability Inspector that reports parsed transport, TLS/Reality, UDP, DNS and runtime compatibility without showing secrets.
- [x] Add Config Security Scanner for unsafe TLS, missing SNI, insecure DNS and incompatible parameters with remediation guidance.
- [x] Add Subscription Diff that shows real added, removed and changed profiles after refresh while preserving source selection.
- [x] Add opt-in scheduled Subscription refresh with Wi-Fi-only and foreground/background-safe behavior.
- [x] Add persistent Wi-Fi/mobile network profiles for DNS, MTU, QUIC and default profile selection applied only on the next connection.
- [x] Add a fallback chain that moves to an eligible next profile only after a real startup/runtime failure and records the reason.
- [x] Add live connection diagnostics using sanitized native runtime status and logs for DNS, TLS, transport and core failures.
- [x] Add regression tests, Android lifecycle validation, Universal APK, Source archive and checksums for all eight capabilities.

## Fallback Editor & Network Profile controls

- [x] Add persistent per-profile fallback priority editing with compatibility validation and privacy-safe labels.
- [x] Add a complete Wi‑Fi/Mobile Network Profile editor for DNS, MTU, QUIC and default-profile overrides.
- [x] Link both screens from existing Settings and Servers workflows without disturbing selected profile/tab behavior.
- [x] Add regression tests, build a new Universal APK, package Source archive and SHA-256 checksums.

## Subscription quota visibility

- [x] Parse and persist only server-provided Subscription-Userinfo quota/expiry metadata during refresh, without fabricating usage.
- [x] Add a modern profile Modal quota panel with used, remaining, total and progress only when valid metadata exists.
- [x] Add no-metadata and expired states that are explicit and privacy-safe.
- [x] Add regression tests, build Universal APK, package Source archive and SHA-256 checksums.

## Professional reliability and privacy suite

- [ ] Add configuration compatibility checks for engine, TLS/Reality, DNS, UDP and active settings with truthful Unknown states.
- [ ] Add encrypted local Subscription restore points before refresh with a one-tap rollback path.
- [ ] Add smart server recommendation from measured health, errors, engine and current-network eligibility only.
- [ ] Add a local connection timeline for real lifecycle, reconnect, fallback and error events.
- [ ] Add safe profile-share output that removes credentials, keys and sensitive URLs by design.
- [ ] Add backup/subscription health checks for structural validity and safe restore readiness.
- [ ] Add per-Subscription policies for Wi‑Fi-only refresh, fallback eligibility and smart-recommendation inclusion.
- [ ] Add UI, regression coverage, Android validation, Universal APK, Source archive and checksums.

## Release packaging requested by user

- [x] Build and verify the Universal APK for the current reliability changes.
- [x] Package the matching complete Source archive and SHA256SUMS.
- [x] Deliver APK, Source archive, checksums and release checkpoint together.


## sing-box libbox crash fix

- [x] Diagnose ABI/native symbol loading failure at Libbox.init and verify packaged libbox symbols.
- [x] Guard sing-box validate/start paths so native initialization failures become controlled errors, never process crashes.
- [x] Add regression coverage for missing/unavailable libbox initialization and preserve Xray behavior.
- [x] Rebuild and deliver matching Universal APK, Source archive and SHA256SUMS.


## Hysteria2 start crash investigation

- [x] Capture and classify the real Android native crash during Hysteria2/sing-box Start.
- [x] Contain service/runtime exceptions and surface a sanitized failure event instead of process termination.
- [x] Fix the underlying libbox, TUN, or lifecycle cause and verify Xray remains unaffected.
- [x] Add regression coverage and deliver a new Universal APK, Source archive and SHA256SUMS.


## Hysteria2 intermittent Start crash

- [ ] Capture intermittent orange-state hang and immediate process-exit traces across Start attempts.
- [x] Add a bounded Start timeout and a single-owner state machine so repeated taps cannot race native startup.
- [x] Surface every startup failure through sanitized runtime state and visible notification/modal feedback.
- [x] Verify Hysteria2 TUN/runtime cleanup and preserve Xray behavior before delivery.


## Persistent crash breadcrumb and Activity recovery

- [x] Persist sanitized sing-box Start breadcrumbs across process death.
- [x] Restore and display the last native startup stage and failure in Activity after reopening.
- [x] Add regression coverage for breadcrumb persistence and clear it only after a healthy connection.


## Bridge boundary crash trace

- [x] Trace and persist bridge stages after start-request through Intent dispatch and service receipt.
- [x] Convert bridge/native dispatch failures into visible Activity diagnostics without process termination.
- [x] Add regression coverage and deliver the corrected Universal APK, Source archive and checksum.


## Diagnostics and crash display correction

- [x] Mark persisted breadcrumbs as historical diagnostics, not active Error events.
- [x] Clear or supersede stale breadcrumbs after a successful connection and label the current runtime state separately.
- [x] Harden sing-box start failure handling so stage-specific failures never terminate the app process.
- [x] Add regression tests and deliver a new Universal APK, Source archive and SHA256SUMS.


## sing-box/Hysteria2 rewrite

- [x] Audit the complete libbox artifact, JNI loading, CommandServer lifecycle and TUN callback contract.
- [x] Replace the current sing-box startup path with an explicit serialized state machine and cancellation boundary.
- [ ] Rebuild Hysteria2 configuration and runtime error handling without fake Connected state.
- [x] Add native and regression tests, then deliver Universal APK, Source archive and SHA256SUMS.


## Early runtime-enter failure

- [x] Remove stale breadcrumb ambiguity and persist the actual exception boundary at runtime entry.
- [x] Guard service/runtime entry before any sing-box initialization and surface a sanitized cause.
- [x] Add regression coverage and deliver a corrected Universal APK, Source archive and SHA256SUMS.


## Full sing-box rewrite requested

- [ ] Replace the current libbox setup/start path rather than layering another patch on it.
- [ ] Isolate Hysteria2 startup from the existing Xray service logic while retaining one Android VpnService owner.
- [ ] Verify the new lifecycle on the supplied Hysteria2 profile and deliver only after real device validation evidence.


## Sing-box clean re-integration and version consistency

- [x] Remove the current incompatible sing-box integration and audit all references before re-adding it.
- [x] Reintegrate libbox behind a native capability gate with manifest and ABI verification; unsupported startup must return Unavailable, never crash.
- [x] Align versionName/versionCode across Expo, Android Gradle and About after the clean integration.
- [x] Run Xray regression, Android build and package Universal APK, Source archive and SHA256SUMS.


## Hysteria2 universal crash report

- [x] Reproduce and classify the shared Hysteria2/sing-box crash across multiple profiles using restored screenshots and native breadcrumbs.
- [x] Add a non-crashing Hysteria2 startup boundary that returns an explicit unavailable/error state instead of terminating Activity or process.
- [ ] Verify Xray start/stop behavior remains unchanged and package a new Universal APK, Source archive and SHA256SUMS.

## Baryo VPN 3.2 Xray-only redesign (restored workspace)

- [x] Remove every sing-box and Hysteria2 reference from native code, AAR dependency, parser, models, UI, diagnostics, tests and build configuration.
- [x] Keep Xray-only connection behavior real and stable, with no fake engine or protocol states.
- [x] Redesign the Home dashboard with a professional red-accent visual system and real connection metrics only.
- [ ] Synchronize all release metadata to 3.2, run checks, build Universal APK, package Source archive and SHA256SUMS.

## Direct 3.2 artifact delivery follow-up

- [ ] Attach the corrected Baryo VPN 3.2 Source archive directly instead of only returning a checkpoint link.
- [ ] Build and attach a matching Universal APK, or clearly report the Android SDK blocker and do not label an older APK as 3.2.

## Urgent exact 3.2 artifact delivery

- [ ] Restore valid Android SDK and required libXray native artifact for the current Xray-only source.
- [ ] Produce a genuinely matching BaryoVPN-v3.2.0-universal.apk and verify its embedded version and ABIs.
- [ ] Repackage the exact current source and generate combined SHA256SUMS; attach only the matching 3.2 artifacts.

## Build 3.2 APK now

- [ ] Produce the actual BaryoVPN-v3.2.0-universal.apk from the current Xray-only source and verify embedded version/ABIs before delivery.
- [ ] Generate and attach the APK checksum with the exact 3.2 artifact.

## Baryo VPN 3.1.4 exact release

- [ ] Synchronize app metadata, About and Android version fields to 3.1.4 with the next versionCode.
- [ ] Build and verify a real Universal APK labeled 3.1.4 from the current source.
- [ ] Package the matching Source archive and SHA256SUMS and attach all three artifacts.

## Universal APK without version constraint

- [ ] Build a real Universal APK from the current Xray-only source with red Home design, regardless of version number.
- [ ] Verify both arm64-v8a and armeabi-v7a are packaged and attach APK plus SHA256 checksum.

## APK ZIP and SHA256 delivery

- [ ] Build the current Baryo VPN Android project and confirm the APK is a real successful release artifact.
- [ ] Put the built APK into a ZIP and provide SHA-256 checksums for both APK and ZIP.

## Build failure remediation

- [ ] Diagnose the Gradle daemon/CMake failure and identify the exact native task causing termination.
- [ ] Apply the smallest safe build configuration fix while preserving the Xray-only app behavior.
- [ ] Re-run checks and build, then package only a verified APK and checksum.

## Newest-first profiles and protocol refresh

- [x] Insert newly added profiles at the top of their own manual or Subscription group and persist that order across restart.
- [x] Refresh real Xray parsing, validation and config generation for VLESS, VMess, Trojan and Shadowsocks.
- [x] Add regression tests for newest-first ordering and the four protocol variants; report build status honestly.

## Current-version APK delivery

- [ ] Build the current checked-in Baryo VPN version, not the previous release.
- [ ] Verify version and ABIs, then attach the matching APK, Source archive and SHA-256 files.

## v3.1.4 current-session delivery

- [x] Confirm version metadata remains v3.1.4/versionCode 51.
- [x] Remove stale Worklets Babel plugin reference.
- [x] Remove unused Gesture Handler root wrapper and direct dependency from the application source to reduce native build footprint.
- [x] Pass TypeScript check and regression suite: 33 passed, 1 skipped.
- [ ] Produce and verify a fresh v3.1.4 Universal APK; sandbox Gradle/Kotlin build remains resource-blocked or stalls during native autolinking.
- [ ] Package and checksum a source archive representing the current working tree.
- [ ] Do not deliver any older-version APK as v3.1.4.

## Cleanup and organized APK delivery request

- [x] Preserve `/home/ubuntu/BaryoVPN-delivery/3.1.3` source artifacts and do not delete the v3.1.3 source archive.
- [x] Remove only redundant old delivery archives, Gradle/CMake caches, node_modules, stale logs, and temporary build outputs; preserve the active project and checkpoints.
- [x] Verify all current release metadata, About text, Xray-only protocols, settings, profile ordering, and supported capabilities are synchronized before APK build.
- [x] Build and validate the requested organized APK and generate SHA-256 checksums; do not deliver an unverified or mislabeled APK.

## Editable Ping target

- [x] Add persisted editable Ping URL with default `https://www.google.com/gen_204`.
- [x] Add persisted editable Expected Return Code with default `204`.
- [x] Use the configured URL and expected status for real HTTP reachability checks; report failures honestly.
- [x] Add validation, regression tests, and Settings UI coverage for saving and restoring both fields.

## APK delivery for editable Ping target

- [x] Build a fresh Android APK containing the editable Ping URL and Expected Return Code feature.
- [x] Verify the APK archive, version metadata, included ABIs, and SHA-256 before delivery.

## EAS Gradle build blocker

- [x] Collect the full EAS Run gradlew failure log, especially the first `FAILURE`, `What went wrong`, and `Caused by` lines.
- [x] Audit EAS, Gradle, Expo config, Android SDK/NDK and native dependency settings against the failure.
- [x] Apply only a low-risk build fix and rerun TypeScript, tests, and Android validation before claiming APK readiness.

## EAS retry after Gradle memory fix

- [x] Recheck EAS/Expo Android build configuration from checkpoint `4a7a4edd` and confirm APK output settings.
- [x] Run prebuild validation and retry the Android release build without changing VPN functionality.
- [x] If the retry fails, capture the first actionable Gradle error and keep APK delivery pending until verified.

## Repeated EAS build failure at 56%

- [x] Inspect the checked-in Gradle wrapper, AGP/Kotlin versions, Expo SDK alignment, native autolinking and APK packaging configuration.
- [x] Reduce or isolate the native build failure without removing Xray VPN functionality or Ping settings.
- [x] Run a traceable validation/build attempt and record the first actionable error instead of the generic EAS wrapper message.

## Mandatory clean prebuild and successful Release build

- [x] Locate any available EAS Run gradlew logs and record the first actionable error.
- [x] Prepare Android SDK/JDK and run `expo prebuild --clean -p android`.
- [x] Run `./gradlew :app:assembleRelease --stacktrace --no-daemon`, fix the first real failure, and repeat prebuild/build as needed.
- [x] Do not declare completion or request Publish until Gradle prints `BUILD SUCCESSFUL`.

## Final v3.1.4 artifact delivery

- [x] Package source from the exact post-build working tree corresponding to APK v3.1.4.
- [x] Copy and verify the successful Universal APK, generate SHA-256 for APK and source archive, and attach all three files.

## Large-library performance, real Ping, and Subscription hardening

- [x] Profile and Subscription lists remain responsive with large datasets by using virtualization, stable row rendering, memoized derived data, and chunked parsing.
- [x] Make real Ping execution non-blocking, cancellable, timeout-aware, and honest about unreachable or unavailable results.
- [x] Improve Subscription refresh/import reliability with bounded concurrency, deduplication, source isolation, partial-failure reporting, and preserved selection state.
- [x] Add deterministic regression/performance tests, validate on Android, build a fresh APK, package matching source, and generate SHA-256 files.

## Health and HTTP Ping correction

- [x] Make the configured Ping URL and expected HTTP status the authoritative real Health check.
- [x] Add bounded timeout and cancellation so a blocked endpoint cannot hang the test screen or repeated Ping-all flow.
- [x] Display real reachable/unreachable/status/latency results without fabricated values.
- [x] Add regression tests, rebuild APK, package matching source, and generate SHA-256 checksums.

## Advanced WebSocket and truthful traffic metrics

- [x] Audit and extend advanced WebSocket transport fields through parser, profile model, editor, and Xray config generation without fake support.
- [x] Add real WebSocket settings guidance and validation for path, Host header, TLS/SNI, ALPN, security, and transport compatibility.
- [x] Verify native Xray traffic counters are session-scoped, reset on each connection, and never show bytes for disconnected or failed profiles.
- [x] Remove or correct any fabricated Upload/Download values; show Unknown/No active session when runtime statistics are unavailable.
- [x] Add regression coverage for WebSocket config generation and truthful traffic-stat lifecycle, then build and deliver updated Universal APK, source ZIP, and SHA-256 checksums.

## Layout overflow and traffic display correction

- [x] Fix Minimum TLS Version control overflow in Settings on narrow Android screens.
- [x] Fix Current session usage text overflow in Home while the VPN is connected.
- [x] Keep Ping URL exclusively as an HTTP reachability/status probe; do not use it as a fake speed test.
- [x] Verify Upload/Download are shown only from a valid runtime source and add regression coverage for unavailable Device VPN counters.
- [x] Run checks, verify responsive preview, save a checkpoint, and deliver updated APK/source/checksums.

## Real Xray traffic measurement from attached specification

- [x] Audit the current Xray/libXray statistics integration, TUN lifecycle, and existing Home traffic data source against the attached specification.
- [x] Enable and consume real Xray StatsService or Metrics counters when supported by the bundled libXray artifact; do not use Ping URL, speed-test servers, random values, or global TrafficStats as the primary source.
- [x] Implement session-scoped counter baselines and 500–1000 ms delta-based rates with reset, stale, negative-delta, overflow, reconnect, and lifecycle handling.
- [x] Keep Home UI unchanged while ensuring Download/Upload cards distinguish instantaneous speed from session totals and show unavailable state when counters cannot be obtained.
- [x] Add regression tests, run clean validation/build, package the matching Universal APK, complete source ZIP, SHA-256 checksums, and update release metadata/About.

## Port collision and Ping regression

- [x] Reproduce and isolate the 127.0.0.1:8080 bind collision between local HTTP proxy and Xray runtime.
- [x] Preserve the configured Google HTTP Ping URL and its Health behavior; do not route traffic counters through the Ping endpoint.
- [x] Make local proxy port allocation conflict-safe and ensure Home status/timer/metrics remain functional after start or failure.
- [x] Add regression coverage for port collision, Ping separation, and Home lifecycle state.
- [x] Run clean validation/build, save a checkpoint, and deliver updated APK/source/checksums.

## Preserve all Proxy inbounds while fixing Ping collision

- [x] Restore the full production inbound set; do not remove HTTP 8080 or SOCKS 10808 from normal Proxy mode.
- [x] Allocate a temporary free local SOCKS port for standalone Google Ping tests and pass that port into the test config/proxy.
- [x] Keep Google Ping, Home timer/status, WebSocket, and real Xray traffic counters independent and functional.
- [x] Add regression coverage proving normal Proxy inbounds remain present and Ping does not require binding HTTP 8080.
- [x] Run checks and clean Android build, then package the corrected APK/source/checksums.

## Connected Health, Live insights, and clearer UX

- [x] Replace the Connected-state Health rejection with a clear non-disruptive flow that does not stop the active VPN.
- [x] Make Home Live metrics reflect only valid runtime data, with explicit unavailable/stale states and no fabricated values.
- [x] Replace the passive Current session presentation with a useful Connection Insights card without removing underlying session data.
- [x] Improve user-facing error/status messages while preserving all existing actions and capabilities.
- [x] Reorganize Settings into clearer categories and add balanced blue/red visual accents.
- [x] Add regression and responsive UI checks, build the release, and package APK/source/checksums.

## Live connection, profile sharing, and traffic counters

- [x] Make Live connection duration update continuously while connected and show the freshness of the latest runtime sample.
- [x] Improve Live connection cards with clear connected/connecting/stale/unavailable states without fabricated metrics.
- [x] Add profile Share action using Android share sheet while redacting secrets where required.
- [x] Add a polished QR Code modal for sharing supported profile links/configuration safely.
- [x] Trace why Upload/Download counters remain static during an active VPN and fix the real runtime source or expose an explicit unavailable state.
- [x] Add regression/responsive tests, build the release, and package APK/source/checksums.

## QR canvas fix and real traffic monitor

- [x] Replace QR generation with a React Native/Web-compatible implementation that does not require a browser canvas element at runtime.
- [x] Keep profile Share and QR payload functionality without exposing secrets in logs or silently dropping supported profile data.
- [x] Remove the Connection Insights card and replace it with a practical Traffic Monitor card.
- [x] Show session download/upload totals from real runtime counters, plus live rates only when a fresh valid sample exists; never derive them from Ping.
- [x] Add regression/UI checks, build the release, and package APK/source/checksums.

## Standard QR import and Home diagnostics

- [x] Generate scanner-compatible standard VLESS/VMess/Trojan/Shadowsocks URI payloads for QR when the profile can be represented losslessly.
- [x] Provide a clear unsupported/export fallback for profiles that cannot safely become a standard URI; do not emit an opaque payload that other apps cannot import.
- [x] Add a Home Quick Diagnostics action showing real VPN state, Health result, DNS/routing mode, last traffic sample freshness, and actionable next step.
- [x] Add parser/UI regression tests, validate QR payloads with the existing import parser, build the release, and package APK/source/checksums.

## Secure VPN sharing to hotspot and LAN clients

- [x] Audit current Android VpnService routes, allowed/disallowed apps, DNS handling, socket protection, and local proxy behavior for downstream clients.
- [x] Define an explicit Share VPN mode with clear Android capability boundaries; do not claim hotspot forwarding if the OS/build cannot provide it.
- [x] Implement safe downstream forwarding/NAT/DNS handling where supported, preserving Kill Switch and preventing DNS leaks.
- [x] Add settings and status feedback for Wi-Fi hotspot, LAN, and USB/tether-like sharing paths without removing existing VPN modes.
- [x] Add native/regression tests, device-validation guidance, clean build, and package APK/source/checksums.

## Local Proxy start regression

- [x] Reproduce the Local Proxy start failure independently of Wi-Fi versus mobile data.
- [x] Capture the first real Xray/native error, including profile selection and 8080/10808 bind state.
- [x] Fix Proxy start/stop lifecycle without removing HTTP, SOCKS5, LAN sharing, or Device VPN functionality.
- [x] Replace ambiguous Need attention feedback with actionable state and error details.
- [x] Add regression tests, clean Android build, and package the corrected APK/source/checksums.

## Complete protocol specification expansion

- [ ] Audit current parser, profile types, config builder, native engine boundaries, and UI against the requested protocol matrix.
- [ ] Extend real protocol parsing and import/export for supported URI, JSON, QR, TLS, REALITY, transport, credential, and routing fields.
- [ ] Extend generated Xray configurations with validated transport/security fields and reject unsupported combinations clearly.
- [ ] Add persistent UI controls and compatibility detection for shared features, fallback, load balancing, timeout, keep-alive, chaining, and multiplex where truly supported.
- [ ] Add parser/config/native regression coverage and direct libXray validation for every newly supported combination.
- [ ] Run clean Android Release build and deliver Universal APK, complete source ZIP, SHA-256, version, build result, and changelog.
