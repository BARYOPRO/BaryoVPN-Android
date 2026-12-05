export type PingRoute = "active" | "standalone" | "blocked";

/**
 * Select the only safe probe for the current lifecycle snapshot.
 *
 * Active probing is valid only for the profile that owns the connected VPN
 * session. Standalone probing is valid only after native teardown completed;
 * connecting/disconnecting/error states must not start another probe.
 */
export function resolvePingRoute(
  state: string,
  selectedProfileId: string | null,
  profileId: string,
): PingRoute {
  if (state === "connected" && selectedProfileId === profileId) return "active";
  if (state === "disconnected") return "standalone";
  return "blocked";
}
