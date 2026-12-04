import { describe, expect, it } from "vitest";

import { connectedDnaLabel } from "../lib/vpn/connection-origin";
import type { ConnectionOrigin } from "../lib/vpn/types";

const origin: ConnectionOrigin = {
  kind: "dna",
  dnaId: "dna-gaming",
  dnaName: "Gaming DNA",
};

describe("connectedDnaLabel", () => {
  it("labels the live connected session with the DNA name", () => {
    expect(connectedDnaLabel({ state: "connected" }, origin)).toBe(
      "Connected via Gaming DNA",
    );
  });

  it.each(["disconnected", "connecting", "error"] as const)(
    "does not label a %s session as connected via DNA",
    (state) => {
      expect(connectedDnaLabel({ state }, origin)).toBeNull();
    },
  );

  it("does not infer DNA from an active profile when there is no DNA origin", () => {
    expect(connectedDnaLabel({ state: "connected" }, null)).toBeNull();
  });
});
