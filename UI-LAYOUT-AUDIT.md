

## Typography refinement and new Settings feature

- Reduced oversized primary screen headings from 29/30 to 27 and Settings title from 29 to 26; section headings were reduced from 16 to 15 while preserving body readability and the existing visual system.
- Added **Connection Health Center** under Settings → System & Recovery. It presents live tunnel state, selected profile, download/upload rates, recovery mode, a privacy-safe explanation, and a direct link to connection activity.
- The feature is read-only except for navigation: it consumes the existing `status`, `settings`, and `selectedProfile` context values and does not alter VPN state, profiles, network settings, or connection behavior.
- Unit tests: 72 passed. TypeScript: passed. Lint: 0 errors with one pre-existing warning in `app/editor.tsx`.

## Home dashboard improvement — 4.4.13

The lower Home dashboard was reorganized after reviewing the supplied screenshot. The existing Live connection, Traffic monitor, Quick diagnostics, and Active routing sections remain intact. A new Action center now groups practical actions into compact responsive cards: Test server, Secure backup, and Tune protection. A Protection snapshot summarizes the currently active IPv6 leak protection, certificate validation, DNS cache, and automatic recovery posture without changing any of those settings.

The Test server action calls the existing profile test operation and reports the result through the existing notice UI; it does not create new network behavior. The lower typography and section heading scale were tightened to reduce visual heaviness and the new cards use flexible sizing, wrapping, minimum widths, and constrained text containers for smaller screens.
