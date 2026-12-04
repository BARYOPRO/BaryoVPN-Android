import type { StartupDestination, VpnMode } from "./types";

const STARTUP_PATHS: Record<StartupDestination, string> = {
  home: "/",
  servers: "/servers",
  proxy: "/proxy",
  activity: "/activity",
  settings: "/settings",
};

export function effectiveStartupDestination(
  destination: StartupDestination,
  mode: VpnMode,
): StartupDestination {
  if (!(destination in STARTUP_PATHS)) return "home";
  return destination === "proxy" && mode === "vpn" ? "home" : destination;
}

export function startupDestinationPath(
  destination: StartupDestination,
  mode?: VpnMode,
) {
  const safeDestination = mode
    ? effectiveStartupDestination(destination, mode)
    : destination in STARTUP_PATHS
      ? destination
      : "home";
  return STARTUP_PATHS[safeDestination];
}
