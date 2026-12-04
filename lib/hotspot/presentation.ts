export type DetectedNetworkFacts = {
  wifiConnected?: boolean;
  mobileConnected?: boolean;
  ethernetConnected?: boolean;
};

export function summarizeDetectedNetworks(
  state: DetectedNetworkFacts | null | undefined,
): string {
  if (!state) return "Checking networks";
  const networks: string[] = [];
  if (state.wifiConnected) networks.push("Wi-Fi");
  if (state.mobileConnected) networks.push("Mobile data");
  if (state.ethernetConnected) networks.push("Ethernet");
  return networks.length > 0
    ? networks.join(" + ")
    : "No physical network detected";
}

export function getNetworkSummaryLabel(
  state: DetectedNetworkFacts | null | undefined,
  loading: boolean,
): string {
  if (state) return summarizeDetectedNetworks(state);
  return loading ? "Checking networks" : "Network status unavailable";
}

export function getConnectivityLabel(
  state: DetectedNetworkFacts | null | undefined,
  loading: boolean,
  connected: boolean | undefined,
): string {
  if (!state) return loading ? "Checking" : "Unavailable";
  return connected ? "Connected" : "Off";
}

/** Formats the host and port copied into proxy clients, including IPv6. */
export function formatHostPort(address: string, port: number): string | null {
  const host = address.trim();
  if (!host) return null;
  const isBracketed = host.startsWith("[") && host.endsWith("]");
  const formattedHost = host.includes(":") && !isBracketed ? `[${host}]` : host;
  return `${formattedHost}:${port}`;
}

/** Never turns a missing native observation into a fabricated zero. */
export function formatGatewayObservationCount(
  available: boolean,
  value: number | null | undefined,
  partial = false,
): string {
  if (!available || value == null || !Number.isSafeInteger(value) || value < 0)
    return "Unavailable";
  return partial ? `${value} · partial` : String(value);
}
