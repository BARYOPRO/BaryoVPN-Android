import { describe, expect, it } from "vitest";
import {
  classifyDiagnostic,
  prepareDiagnosticLog,
} from "../lib/vpn/diagnostics";

describe("diagnostic presentation", () => {
  it("does not duplicate a category already emitted by native runtime", () => {
    const result = prepareDiagnosticLog({
      id: "1",
      timestamp: 1,
      level: "warn",
      message: "[NETWORK] Network changed: Mobile · validated",
    });
    expect(result.message).toBe(
      "[NETWORK] Network changed: Mobile · validated",
    );
    expect(result.message).not.toContain("[NETWORK] [NETWORK]");
  });

  it("adds one category to an uncategorised event", () => {
    const result = prepareDiagnosticLog({
      id: "2",
      timestamp: 1,
      level: "error",
      message: "DNS resolver failed",
    });
    expect(result.message).toBe("[DNS] DNS resolver failed");
  });

  it("classifies OpenSSL syscall failures as TLS diagnostics", () => {
    expect(
      classifyDiagnostic("SSL_ERROR_SYSCALL during outbound handshake"),
    ).toBe("tls");
  });
});
