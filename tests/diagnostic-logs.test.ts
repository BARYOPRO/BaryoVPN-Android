import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  describeDiagnosticForUser,
  formatDiagnosticTimestamp,
  sanitizeDiagnosticMessage,
} from "../lib/vpn/diagnostic-logs";

describe("diagnostic log privacy", () => {
  it("redacts dynamic Outline and Shadowsocks keys before display/copy", () => {
    const safe = sanitizeDiagnosticMessage(
      "loaded ssconf://keys.example/private-token#name then tested ss://user:password@server:443",
    );
    expect(safe).not.toContain("private-token");
    expect(safe).not.toContain("user:password");
    expect(safe).toContain("ssconf://[redacted]");
    expect(safe).toContain("ss://[redacted]");
  });

  it("redacts credentials, URLs, IP addresses and UUIDs", () => {
    const safe = sanitizeDiagnosticMessage(
      "password=hunter2 endpoint=https://private.example/key 203.0.113.20 123e4567-e89b-12d3-a456-426614174000",
    );
    expect(safe).not.toContain("hunter2");
    expect(safe).not.toContain("private.example");
    expect(safe).not.toContain("203.0.113.20");
    expect(safe).not.toContain("123e4567-e89b-12d3-a456-426614174000");
    expect(safe).toContain("[URL redacted]");
    expect(safe).toContain("[IP redacted]");
    expect(safe).toContain("[UUID redacted]");
    const hostname = sanitizeDiagnosticMessage(
      "connected to ss-edge.private.example:443",
    );
    expect(hostname).not.toContain("ss-edge.private.example");
    expect(hostname).toContain("[host redacted]");
  });

  it("bounds message length and formats invalid timestamps safely", () => {
    expect(sanitizeDiagnosticMessage("x".repeat(1500))).toHaveLength(1000);
    expect(formatDiagnosticTimestamp(Number.NaN)).toBe("--:--:--");
    expect(formatDiagnosticTimestamp(0)).toBe("--:--:--");
    expect(formatDiagnosticTimestamp(Date.now())).not.toBe("--:--:--");
  });

  it("summarizes technical failures in plain language without exposing hosts", () => {
    expect(
      describeDiagnosticForUser(
        "TLS handshake failed with secret.example.net:443",
        "error",
      ),
    ).toBe(
      "The secure connection could not be completed. Check your network and try again.",
    );
    expect(describeDiagnosticForUser("Connection established", "info")).toBe(
      "Your connection is ready.",
    );
  });

  it("uses one scrollable log list with initial rows, loading feedback and sanitized copy", () => {
    const home = readFileSync("app/(tabs)/index.tsx", "utf8");
    const provider = readFileSync("lib/vpn/VpnProvider.tsx", "utf8");
    expect(home).toContain('diagnosticsTab === "overview"');
    expect(home).toContain("Problems");
    expect(home).toContain("Warnings");
    expect(home).toContain("initialNumToRender={8}");
    expect(home).toContain("nestedScrollEnabled");
    expect(home).toContain("Getting your recent activity");
    expect(home).toContain("describeDiagnosticForUser(");
    expect(home).toContain("entry.message,");
    expect(home).toContain('accessibilityLabel="Copy redacted logs"');
    expect(home).toContain("sanitizeDiagnosticMessage(entry.message)");
    expect(home).toContain('accessibilityLabel="Close quick diagnostics"');
    const readIndex = provider.indexOf(
      "const nextLogs = BaryoVpnNative.getLogs();",
    );
    const commitIndex = provider.indexOf(
      "lastLogRevision.current = normalizedStatus.logRevision;",
    );
    expect(readIndex).toBeGreaterThanOrEqual(0);
    expect(commitIndex).toBeGreaterThan(readIndex);
  });
});
