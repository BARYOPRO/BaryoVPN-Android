import { describe, expect, it, vi } from "vitest";

import {
  flushProtectedUsageSafely,
  restoreProtectedUsagePending,
} from "../lib/vpn/protected-usage-retry";

describe("protected usage retry", () => {
  it("restores pending bytes and makes the next enforcement eligible after a rejected save", async () => {
    const traffic = {
      profileId: "profile-1",
      sessionId: "session-1",
      pendingBytes: 0,
      lastFlushedAt: Date.now(),
    };
    const pendingBytes = 512 * 1024;
    const onFailure = vi.fn(() =>
      restoreProtectedUsagePending(
        traffic,
        "profile-1",
        "session-1",
        pendingBytes,
      ),
    );
    const result = await flushProtectedUsageSafely(
      async () => {
        throw new Error("storage unavailable");
      },
      onFailure,
    );

    expect(result).toBeUndefined();
    expect(onFailure).toHaveBeenCalledOnce();
    expect(traffic.pendingBytes).toBe(pendingBytes);
    expect(traffic.lastFlushedAt).toBe(0);
  });

  it("does not credit a stale flush to a different profile or session", () => {
    const traffic = {
      profileId: "profile-2",
      sessionId: "session-2",
      pendingBytes: 120,
      lastFlushedAt: 50,
    };

    restoreProtectedUsagePending(traffic, "profile-1", "session-1", 500);

    expect(traffic.pendingBytes).toBe(120);
    expect(traffic.lastFlushedAt).toBe(50);
  });

  it("returns successful saves without invoking recovery", async () => {
    const onFailure = vi.fn();
    const result = await flushProtectedUsageSafely(
      async () => ["updated-profile"],
      onFailure,
    );

    expect(result).toEqual(["updated-profile"]);
    expect(onFailure).not.toHaveBeenCalled();
  });
});
