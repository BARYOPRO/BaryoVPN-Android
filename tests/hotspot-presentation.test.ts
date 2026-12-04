import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  formatHostPort,
  formatGatewayObservationCount,
  getConnectivityLabel,
  getNetworkSummaryLabel,
  summarizeDetectedNetworks,
} from "../lib/hotspot/presentation";

describe("Hotspot network presentation", () => {
  it("shows detected Wi-Fi and mobile networks independently of route selection", () => {
    expect(
      summarizeDetectedNetworks({
        wifiConnected: true,
        mobileConnected: false,
      }),
    ).toBe("Wi-Fi");
    expect(
      summarizeDetectedNetworks({ wifiConnected: true, mobileConnected: true }),
    ).toBe("Wi-Fi + Mobile data");
    expect(
      summarizeDetectedNetworks({
        wifiConnected: false,
        mobileConnected: true,
      }),
    ).toBe("Mobile data");
  });

  it("handles ethernet, empty and not-yet-loaded snapshots", () => {
    expect(summarizeDetectedNetworks({ ethernetConnected: true })).toBe(
      "Ethernet",
    );
    expect(summarizeDetectedNetworks({})).toBe("No physical network detected");
    expect(summarizeDetectedNetworks(null)).toBe("Checking networks");
  });

  it("distinguishes a pending network snapshot from an unavailable one", () => {
    expect(getNetworkSummaryLabel(null, true)).toBe("Checking networks");
    expect(getNetworkSummaryLabel(null, false)).toBe(
      "Network status unavailable",
    );
    expect(getConnectivityLabel(null, true, undefined)).toBe("Checking");
    expect(getConnectivityLabel(null, false, undefined)).toBe("Unavailable");
    expect(getConnectivityLabel({ wifiConnected: true }, false, true)).toBe(
      "Connected",
    );
    expect(getConnectivityLabel({ wifiConnected: false }, false, false)).toBe(
      "Off",
    );
  });
});

describe("Hotspot endpoint copy formatting", () => {
  it("copies IPv4 host and port without changing the expected value", () => {
    expect(formatHostPort("192.168.4.1", 8080)).toBe("192.168.4.1:8080");
  });

  it("brackets IPv6 hosts so the copied host:port is unambiguous", () => {
    expect(formatHostPort("2001:db8::8", 10808)).toBe("[2001:db8::8]:10808");
    expect(formatHostPort("[2001:db8::8]", 8080)).toBe("[2001:db8::8]:8080");
  });

  it("does not copy an empty local address", () => {
    expect(formatHostPort("  ", 8080)).toBeNull();
  });
});

describe("Hotspot connection observations", () => {
  it("distinguishes unavailable sampling from a real zero and labels partial samples", () => {
    expect(formatGatewayObservationCount(false, 0)).toBe("Unavailable");
    expect(formatGatewayObservationCount(true, 0)).toBe("0");
    expect(formatGatewayObservationCount(true, 3, true)).toBe("3 · partial");
    expect(formatGatewayObservationCount(true, null)).toBe("Unavailable");
  });

  it("exposes transport control, per-port TCP observations, and a redacted activity log", () => {
    const source = readFileSync(resolve(__dirname, "../app/hotspot.tsx"), "utf8");
    expect(source).toContain('accessibilityLabel="Allow UDP on SOCKS5 Gateway"');
    expect(source).toContain("hotspotGatewayUdpEnabled");
    expect(source).toContain("gatewaySessionsByPort");
    expect(source).toContain("gatewayClientAddressesByPort");
    expect(source).toContain("Recent Gateway activity");
    expect(source).toContain("sanitizeDiagnosticMessage(entry.message)");
  });
});
