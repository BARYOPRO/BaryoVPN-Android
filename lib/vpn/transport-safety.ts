import type { ServerProfile, VpnSettings } from "./types";

type SafetyDecision = {
  settings: VpnSettings;
  reasons: string[];
};

/**
 * Applies only connection-local safety corrections. The persisted settings are
 * never mutated. This is deliberately conservative for transports where Xray
 * already frames traffic or where UDP/fragmentation can be black-holed.
 */
export function applyTransportSafety(
  profile: ServerProfile,
  secureOutbound: Record<string, unknown>,
  requested: VpnSettings,
): SafetyDecision {
  if (requested.transportSafetyGuard !== true) {
    return { settings: requested, reasons: [] };
  }

  const reasons: string[] = [];
  const next: VpnSettings = { ...requested };
  const stream =
    secureOutbound.streamSettings &&
    typeof secureOutbound.streamSettings === "object"
      ? (secureOutbound.streamSettings as Record<string, unknown>)
      : undefined;
  const network = String(
    stream?.network || stream?.method || "tcp",
  ).toLowerCase();
  const normalizedNetwork =
    network === "raw" ? "tcp" : network === "websocket" ? "ws" : network;

  // gRPC, XHTTP and mKCP have their own framing/multiplexing behavior. Adding
  // Xray mux on top can increase latency or cause intermittent stream stalls.
  if (next.enableMux && ["grpc", "xhttp", "kcp"].includes(normalizedNetwork)) {
    next.enableMux = false;
    reasons.push(
      `${normalizedNetwork.toUpperCase()} uses native stream framing; Mux disabled for this connection`,
    );
  }

  // QUIC cannot work when UDP is disabled. Prefer the stable TCP path instead
  // of emitting a config that appears connected but carries no traffic.
  const requestedVideo = next.videoTransportMode ?? "auto";
  if (
    !next.enableUdp &&
    (requestedVideo === "udp" || requestedVideo === "both")
  ) {
    next.videoTransportMode = "tcp";
    next.quicMode = "force-tcp";
    reasons.push("UDP is disabled; video transport switched to TCP fallback");
  }

  // Fragmentation is only meaningful for direct TCP-style Freedom dialing. It
  // must not be allowed to influence a UDP-native server transport.
  if (
    next.fragmentPackets !== "off" &&
    ["quic", "kcp", "grpc", "xhttp"].includes(normalizedNetwork)
  ) {
    next.fragmentPackets = "off";
    next.fragmentProfile = "custom";
    reasons.push(
      `${normalizedNetwork.toUpperCase()} does not support safe direct-TCP fragmentation; Fragment disabled`,
    );
  }

  // Maximum Web Turbo is intentionally capped on constrained transports. This
  // preserves the user preference while avoiding excessive concurrent streams.
  if (
    next.webTurboMode === "maximum" &&
    ["grpc", "xhttp", "kcp"].includes(normalizedNetwork) &&
    next.muxConcurrency > 32
  ) {
    next.muxConcurrency = 32;
    reasons.push(
      "Transport Guard capped Web Turbo concurrency at 32 for stability",
    );
  }

  return { settings: next, reasons };
}

export function transportSafetySummary(reasons: string[]): string {
  return reasons.length === 0
    ? "Transport Guard: selected settings are compatible"
    : `Transport Guard: ${reasons.join("; ")}`;
}
