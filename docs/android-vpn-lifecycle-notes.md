# Android VPN lifecycle notes

The official Android VPN guide states that a `VpnService` should transition to a foreground service on Android 8+ and that the active connection should expose a non-dismissible notification. It also states that Android can maintain an always-on VPN lifecycle, while applications are responsible for persisting connection configuration between service starts.

For Baryo VPN, the implementation implications are that the service must keep its persisted active configuration when the activity/task disappears, use `START_STICKY`/intent recovery for system restarts, and stop only after an explicit Stop action or `onRevoke`. It should not depend on a latency probe to establish a valid profile.

Android's service overview further explains that a started foreground service can continue while the user is not interacting with the app, but services can be recreated after resource pressure depending on the `onStartCommand()` return value. The system documentation recommends a separate worker thread for blocking work, which Baryo's VPN service already uses.

References:

- https://developer.android.com/develop/connectivity/vpn
- https://developer.android.com/develop/background-work/services
- https://developer.android.com/develop/background-work/services/fgs
