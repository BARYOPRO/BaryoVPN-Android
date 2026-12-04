# Ghost Mode + Dashboard redesign

## Traffic: was it real?
Yes. `XrayInterop.queryTrafficMetrics` reads `stats.inbound.tun-in.{downlink,uplink}` from Xray's
metrics endpoint over a socket protected from the VPN. No device totals, no timers, no random values.
Change made: JS now polls native status every 1 s (was 1.5 s) to match the 1 s native sampler.
Not verified on a physical device from the build sandbox.

## Ghost Mode (Settings top card, Dashboard card, /privacy screen)
Overlay, not a rewrite: `applyGhostOverlay()` in `lib/vpn/privacy.ts` is used by `buildXrayConfig`
and `nativeOptions`, so every start path (manual, fallback, boot, scheduler) gets it.
While on: strict leak protection, Kill Switch, no Android bypass, no LAN direct route,
all apps tunnelled (per-app lists ignored, kept), DNS never local/ISP (overrides "System" DNS and
Iran Network Assist's localhost resolver), community plain-DNS pool dropped.
Optional extra: block UDP STUN/TURN (`ghostBlockStun`, off by default, may affect calls).
App Trigger is incompatible and is paused when Ghost Mode is enabled.
Boot / schedule / app-trigger stored configs are re-synced when Ghost Mode changes.

## Verification built in
* `auditXrayConfig()` inspects the generated Xray JSON (no direct route, ::/0 blocked, DNS captured,
  no local resolver, loopback-only listeners). Shown on /privacy as "Config proof".
* Live check (button only): ipify + ipwho.is -> exit IP/geo, IPv6 reachability, split exit
  addresses, same-IP-as-before detection, device vs exit time zone.
* It explicitly reports what a VPN cannot fix: GPS/Wi-Fi location, device time zone, logins,
  and that Always-on VPN + "Block connections without VPN" is the only reboot-proof lockdown.

## Dashboard
New `components/dashboard-view.tsx`: animated connect orb, session clock, vitals, server card,
live traffic card with a chart built only from real native samples, Ghost card, route flow, shortcuts.

## Bugs fixed
* "Server test complete" dialog showed an error icon.
* DNS label showed the IP query strategy ("IPV4") instead of the real resolver mode.
* Routing card said "Full dual-stack" even in IPv4-only setups (removed).
* Iran Network Assist silently moved DNS outside the tunnel; now flagged and overridden by Ghost Mode.

## Tests
160 passing (118 before + 28 Ghost/probe + 14 dashboard utils), `tsc --noEmit` clean.

## Subscription Update jumping to another subscription (fixed)
Root causes found in code (the earlier "ref" fix was not actually applied to `refreshSubscription`):
1. `servers.tsx`: the effect on `[tab, subscriptions]` re-applied the route `tab` param after every
   Update (Update changes `subscriptions`), pulling the screen to the tab the dashboard link named.
2. `refreshSubscription` read `profiles`/`selectedId` from a stale render closure after a multi-second
   download; `selectProfile` did not update `selectedIdRef` in the same tick.
3. `replaceSubscriptionProfiles` handed old ids back by `protocol|host|port` in list order, so configs
   sharing an endpoint could swap ids; selection then landed on a sibling config. Now exact
   (endpoint + fingerprint) matches claim ids first.
4. Two simultaneous refreshes could overwrite each other; they are now queued.
Selection rule: same profile id first, then same endpoint, then stay inside the refreshed
subscription; a choice made by the user during the download is respected.
Tests: `tests/subscription-switching.test.ts` (2 of them fail on the old code, all pass now). 168 total.
