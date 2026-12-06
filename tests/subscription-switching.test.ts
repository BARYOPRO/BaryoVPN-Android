import { describe, expect, it, vi } from "vitest";

const local = vi.hoisted(() => ({ memory: new Map<string, string>() }));

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (key: string) => local.memory.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      local.memory.set(key, value);
    },
    removeItem: async (key: string) => {
      local.memory.delete(key);
    },
  },
}));
vi.mock("react-native", () => ({ Platform: { OS: "web" } }));
vi.mock("@/modules/baryo-vpn-native/src/BaryoVpnNativeModule", () => ({
  default: {
    getSecretAsync: vi.fn(),
    saveSecretAsync: vi.fn(),
    deleteSecretAsync: vi.fn(),
  },
}));

import {
  resolveActiveTabKey,
  resolveSubscriptionRefreshSelection,
} from "../lib/vpn/selection";
import { loadProfiles, replaceSubscriptionProfiles } from "../lib/vpn/store";
import type { ServerProfile } from "../lib/vpn/types";

const base = (over: Partial<ServerProfile>): ServerProfile => ({
  id: "x",
  name: "n",
  protocol: "vless",
  host: "h.example.test",
  port: 443,
  createdAt: 1,
  updatedAt: 1,
  isDefault: false,
  kind: "xray",
  ...over,
});

const outbound = (host: string, uuid: string, path = "/") => ({
  tag: "proxy",
  protocol: "vless",
  settings: {
    vnext: [
      { address: host, port: 443, users: [{ id: uuid, encryption: "none" }] },
    ],
  },
  streamSettings: { network: "ws", wsSettings: { path } },
});
const imported = (name: string, host: string, uuid: string, path = "/") => ({
  name,
  protocol: "vless" as const,
  host,
  port: 443,
  kind: "xray" as const,
  outbound: outbound(host, uuid, path),
});

describe("refresh selection never leaves the config or the subscription", () => {
  const a1 = base({ id: "a1", sourceId: "A" });
  const a2 = base({ id: "a2", sourceId: "A", host: "other.example.test" });
  const b1 = base({ id: "b1", sourceId: "B" });
  const c1 = base({ id: "c1", sourceId: "C" });

  it("stays on the exact same config when its id survives the refresh", () => {
    // Two configs of subscription A share protocol|host|port, which is common.
    // The user selected the second one; endpoint matching alone would pick the
    // first one that appears in the refreshed list.
    const twin1 = base({ id: "t1", sourceId: "A", name: "twin 1" });
    const twin2 = base({ id: "t2", sourceId: "A", name: "twin 2" });
    expect(
      resolveSubscriptionRefreshSelection([c1, b1, twin1, twin2], twin2, "A"),
    ).toBe("t2");
  });

  it("never moves to another subscription while refreshing a different one", () => {
    for (const refreshed of ["A", "B", "C"]) {
      expect(
        resolveSubscriptionRefreshSelection([a1, a2, b1, c1], b1, refreshed),
      ).toBe(refreshed === "B" ? "b1" : "b1");
    }
  });

  it("stays inside the refreshed subscription when the config was removed", () => {
    const next = [b1, c1, base({ id: "a9", sourceId: "A", host: "z.test" })];
    expect(resolveSubscriptionRefreshSelection(next, a1, "A")).toBe("a9");
  });

  it("keeps the browsing tab regardless of which config is selected", () => {
    const keys = ["manual", "A", "B", "C"];
    expect(resolveActiveTabKey(keys, "B", a1)).toBe("B");
    expect(resolveActiveTabKey(keys, "C", b1)).toBe("C");
  });
});

describe("store keeps ids attached to the same config", () => {
  it("does not swap ids between configs that share host:port", async () => {
    local.memory.clear();
    const host = "shared.example.test";
    const first = imported(
      "first",
      host,
      "11111111-1111-1111-1111-111111111111",
      "/a",
    );
    const second = imported(
      "second",
      host,
      "22222222-2222-2222-2222-222222222222",
      "/b",
    );
    const other = imported(
      "other",
      "x.example.test",
      "33333333-3333-3333-3333-333333333333",
    );

    await replaceSubscriptionProfiles("A", [first, second, other], "uri-list");
    const before = await loadProfiles();
    const idOf = (name: string) => before.find((p) => p.name === name)!.id;

    // Stored order is newest-first ([other, second, first]); the provider now
    // lists them in a different order, as real subscriptions do between updates.
    await replaceSubscriptionProfiles("A", [first, second, other], "uri-list");
    const after = await loadProfiles();
    const afterId = (name: string) => after.find((p) => p.name === name)!.id;

    expect(afterId("first")).toBe(idOf("first"));
    expect(afterId("second")).toBe(idOf("second"));
    expect(afterId("other")).toBe(idOf("other"));
    // Nothing was reported as changed just because the order moved.
    expect(
      after.every(
        (p) => p.changeState === undefined || p.changeState === "new",
      ),
    ).toBe(true);
  });

  it("refreshing one subscription leaves every other subscription untouched", async () => {
    local.memory.clear();
    await replaceSubscriptionProfiles(
      "A",
      [imported("a", "a.test", "11111111-1111-1111-1111-111111111111")],
      "uri-list",
    );
    await replaceSubscriptionProfiles(
      "B",
      [imported("b", "b.test", "22222222-2222-2222-2222-222222222222")],
      "uri-list",
    );
    await replaceSubscriptionProfiles(
      "C",
      [imported("c", "c.test", "33333333-3333-3333-3333-333333333333")],
      "uri-list",
    );
    const before = await loadProfiles();
    const snapshot = (source: string) =>
      before.filter((p) => p.sourceId === source).map((p) => p.id);

    await replaceSubscriptionProfiles(
      "B",
      [
        imported("b2", "b2.test", "44444444-4444-4444-4444-444444444444"),
        imported("b3", "b3.test", "55555555-5555-5555-5555-555555555555"),
      ],
      "uri-list",
    );
    const after = await loadProfiles();
    expect(after.filter((p) => p.sourceId === "A").map((p) => p.id)).toEqual(
      snapshot("A"),
    );
    expect(after.filter((p) => p.sourceId === "C").map((p) => p.id)).toEqual(
      snapshot("C"),
    );
    // A partial provider response must not delete previously supported profiles.
    expect(after.filter((p) => p.sourceId === "B")).toHaveLength(3);
  });
});

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const source = (path: string) =>
  readFileSync(resolve(__dirname, "..", path), "utf8");

describe("source contracts for the UI-side causes", () => {
  it("applies the route tab parameter only when the parameter changes", () => {
    const servers = source("app/(tabs)/servers.tsx");
    expect(servers).toContain("appliedTabParam");
    expect(servers).not.toMatch(/if \(tab && subscriptions\.some/);
  });

  it("reads live refs, not render-time closures, after the refresh download", () => {
    const provider = source("lib/vpn/VpnProvider.tsx");
    const start = provider.indexOf("const refreshSubscriptionNow");
    const end = provider.indexOf("const addSubscription");
    const body = provider.slice(start, end);
    expect(body).toContain("selectedIdRef.current");
    expect(body).toContain("profilesRef.current");
    expect(body).not.toMatch(
      /profiles\.find\(\s*\(profile\) => profile\.id === selectedId/,
    );
    // Selection ref is updated in the same tick as the tap.
    expect(provider).toMatch(
      /selectedIdRef\.current = id;\s*setSelectedId\(id\)/,
    );
  });

  it("keeps tab taps synchronous and avoids the broad VPN context on Servers", () => {
    const servers = source("app/(tabs)/servers.tsx");
    const provider = source("lib/vpn/VpnProvider.tsx");
    expect(servers).toContain("useVpnServers");
    expect(servers).toContain("const handleTabPress = useCallback");
    expect(servers).toContain("setActiveTab((current) =>");
    expect(provider).toContain("const VpnServersContext");
    expect(provider).toContain("export function useVpnServers()");
  });

  it("keeps large profile lists virtualized and responsive while scrolling", () => {
    const servers = source("app/(tabs)/servers.tsx");
    expect(servers).toContain("const PingRing = memo(function PingRing");
    expect(servers).toContain("initialNumToRender={10}");
    expect(servers).toContain("maxToRenderPerBatch={10}");
    expect(servers).toContain("updateCellsBatchingPeriod={16}");
    expect(servers).toContain("windowSize={7}");
    expect(servers).toContain("removeClippedSubviews");
  });
});
