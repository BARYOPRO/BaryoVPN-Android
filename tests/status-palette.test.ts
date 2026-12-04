import { describe, expect, it } from "vitest";

import {
  connectionTone,
  pingTone,
  trafficTone,
} from "../lib/vpn/status-palette";

describe("semantic status palette", () => {
  it("uses blue while connecting, orange while waiting, and red when connected", () => {
    expect(connectionTone("connecting", "light")).toBe("#2563EB");
    expect(connectionTone("disconnecting", "light")).toBe("#D97706");
    expect(connectionTone("connected", "light")).toBe("#DC2626");
  });

  it("keeps dark-mode tones bright enough for status indicators", () => {
    expect(connectionTone("connecting", "dark")).toBe("#60A5FA");
    expect(connectionTone("connected", "dark")).toBe("#F87171");
  });

  it("classifies ping quality with green, orange, and red", () => {
    expect(pingTone(80, false, "light")).toBe("#15803D");
    expect(pingTone(250, false, "light")).toBe("#D97706");
    expect(pingTone(900, false, "light")).toBe("#B91C1C");
    expect(pingTone(undefined, true, "light")).toBe("#B91C1C");
  });

  it("uses cyan for live traffic and orange while waiting for a sample", () => {
    expect(trafficTone(true, false, "light")).toBe("#0891B2");
    expect(trafficTone(false, true, "light")).toBe("#D97706");
  });
});
