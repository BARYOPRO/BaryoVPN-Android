# Baryo VPN Android — Interface Design Plan

## Product Intent

Baryo VPN is a native Android, privacy-first client for running real Xray profiles. The portrait-first interface must answer three questions immediately: whether the tunnel is active, which server is selected, and how much data has crossed the session. Layout decisions target 9:16 screens and one-handed use, with frequent actions in the lower half and destructive actions behind explicit confirmation.

## Color Choices

| Role | Light | Dark | Usage |
|---|---|---|---|
| Brand red | `#D92D35` | `#FF5A61` | Primary connection action, active selection, key emphasis |
| Deep red | `#A51F28` | `#C52A34` | Pressed states and high-contrast accents |
| Background | `#F7F8FA` | `#0D1014` | Main screen background |
| Surface | `#FFFFFF` | `#171B21` | Cards, sheets, and list rows |
| Border | `#D9DEE5` | `#2A3038` | Dividers and field outlines |
| Success | `#249B61` | `#36C275` | Connected and healthy states |
| Warning | `#B97816` | `#F2A93B` | Connecting and caution states |
| Error | `#C62835` | `#FF6B73` | Errors and destructive actions |

## Screen List

| Screen | Primary content and functionality |
|---|---|
| Home | Connected, Disconnected, or Connecting state; selected profile; large Start/Stop control; real session duration; native-reported traffic totals and rates; active routing summary |
| Servers | Virtualized profile list; manual and named subscription tabs; newest-first ordering; select, test, rename, edit, delete, default, refresh, and import actions |
| Subscription Detail | Source name, profile membership, last refresh, source health, update result, and refresh controls without merging source-owned profiles into Manual |
| Import Sheet | Clipboard import, supported URI import, JSON document selection, backup-file import, and precise parser errors without exposing secrets |
| Profile Editor | Display name, protocol, endpoint preview, transport metadata, and safe save behavior; credentials are not reprinted unnecessarily |
| Backup | Ordinary export by default, optional password encryption, profile/source preservation, and All networks, Wi-Fi only, Mobile data only, or Manual policy selection |
| Activity | Sanitized connection and import events with timestamps, severity, copy-safe details, and clear unavailable states |
| Settings | Grouped Network, Transport, System, Proxy, Routing, Security, and Compatibility controls wired to real Xray/Android behavior |
| About | Product purpose, supported protocols, Xray/TUN architecture, privacy boundary, version, author contact, release notes, and copyright |

## Primary Layouts

Home uses a compact header with the Baryo VPN name and theme control. The connection card occupies the upper half and contains the selected profile, protocol chip, status label, and circular Start/Stop control. A stable timing-based ring animation appears only while connecting. Below it, two compact metric rows show session duration and native-reported traffic values; unavailable values are labeled honestly instead of being simulated. A server shortcut and settings shortcut remain within one-handed reach.

Servers uses a FlatList. Each row contains a protocol icon, display name, shortened endpoint, last real test result, and a compact overflow action. Subscription groups are represented by tabs, while Manual remains a separate tab. The import action is placed at the bottom of the content flow with a touch target large enough for reliable use.

## Key User Flows

For the first connection, the user opens Import, chooses Clipboard or a document, reviews the parsed profile, selects it in Servers, and taps Start on Home. Android VPN permission appears only when required. The Kotlin service creates the TUN interface and starts libXray; Home changes state only from native lifecycle events.

For a subscription, the user creates a named source, imports or refreshes it, and switches between source tabs without changing the active source implicitly. A refresh preserves the selected profile when its identity still exists. For backup, the user chooses ordinary export unless encryption is explicitly enabled, then selects the network policy. For troubleshooting, the user opens Activity or runs a real endpoint test; unavailable latency or traffic is shown as unavailable rather than represented by fake numbers.

## Interaction and Accessibility

The main control and all important actions use touch targets of at least 44dp. Color is never the sole status signal: text, icons, and labels accompany red, green, amber, and error states. Modals dismiss through outside tap and Android Back. Transitions are short and predictable, and no animation is required for understanding the connection state.

## Native Boundary

```text
React Native UI → Xray configuration manager → Kotlin Android module → VpnService/TUN → libXray
```

React Native owns presentation, state, parsing, and local persistence. Privileged networking remains in the Kotlin VpnService and libXray boundary. Secure profile values are stored through the platform secure-storage path, and native logs are sanitized before reaching the UI.
