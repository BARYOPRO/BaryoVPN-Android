import { describe, expect, it } from "vitest";

import { resolvePingRoute } from "../lib/vpn/ping-routing";

describe("VPN profile ping routing", () => {
  it("uses the real standalone probe after a completed disconnect", () => {
    expect(resolvePingRoute("disconnected", "profile-a", "profile-b")).toBe(
      "standalone",
    );
  });

  it("uses active probing only for the selected connected profile", () => {
    expect(resolvePingRoute("connected", "profile-a", "profile-a")).toBe(
      "active",
    );
    expect(resolvePingRoute("connected", "profile-a", "profile-b")).toBe(
      "blocked",
    );
  });

  it("blocks tests while connect or disconnect is still in flight", () => {
    for (const state of ["connecting", "disconnecting", "error"]) {
      expect(resolvePingRoute(state, "profile-a", "profile-a")).toBe("blocked");
    }
  });
});
