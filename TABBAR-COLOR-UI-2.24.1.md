# BaryoVPN 2.24.1 — Color Tab Bar

The floating navigation surface was removed and the original full-width bottom tab bar behavior was restored. The bar now uses a normal Android tab layout with safe-area padding, a subtle top divider and restrained elevation.

Each section now has a distinct live Material icon accent: Home uses the primary accent, Servers blue, Proxy teal, Activity violet, Settings orange and Controls rose. Inactive icons remain softly colored rather than black-and-white. The active tab receives a translucent accent pill, a larger icon and a small underline indicator.

The navigation remains haptic and lazy/frozen as before. The change is visual and does not alter VPN connection behavior.

Validation passed: TypeScript, Prettier, clean Android release build and APK signature verification.
