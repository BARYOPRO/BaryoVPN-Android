import { describe, expect, it } from "vitest";
import {
  appRoutingDescription,
  filterInstalledApps,
  indexInstalledApps,
  normalizeAppPackages,
  validateAppRouting,
} from "../lib/vpn/app-routing";

describe("app routing policies", () => {
  it("normalizes package selections without changing policy meaning", () => {
    expect(
      normalizeAppPackages([
        " com.example.app ",
        "",
        "com.example.app",
        "com.other.app",
      ]),
    ).toEqual(["com.example.app", "com.other.app"]);
  });

  it("allows All and Denylist to have zero or more selected packages", () => {
    expect(() => validateAppRouting("all", [])).not.toThrow();
    expect(() => validateAppRouting("denylist", [])).not.toThrow();
    expect(appRoutingDescription("denylist", 2)).toContain("2 excluded apps");
  });

  it("describes the selected-app trigger contract without changing routing semantics", () => {
    expect(appRoutingDescription("allowlist", 3)).toContain("3 selected apps");
    expect(
      normalizeAppPackages([
        "com.telegram.messenger",
        "com.youtube",
        "com.telegram.messenger",
      ]),
    ).toEqual(["com.telegram.messenger", "com.youtube"]);
  });

  it("requires at least one package for Only selected apps", () => {
    expect(() => validateAppRouting("allowlist", [])).toThrow(
      "Select at least one installed app",
    );
    expect(() =>
      validateAppRouting("allowlist", ["com.example.app"]),
    ).not.toThrow();
    expect(appRoutingDescription("allowlist", 1)).toContain("1 selected app");
  });
});

describe("installed app list derivation", () => {
  it("keeps large lists complete, selected-first, and alphabetically stable", () => {
    const apps = Array.from({ length: 2_000 }, (_, index) => ({
      packageName: `com.example.app${String(index).padStart(4, "0")}`,
      label: `Example ${index}`,
      isSystem: index % 10 === 0,
      enabled: true,
    }));
    const selectedPackages = new Set([
      "com.example.app0005",
      "com.example.app0010",
    ]);

    const result = filterInstalledApps(
      indexInstalledApps(apps),
      "all",
      "",
      selectedPackages,
    );

    expect(result.items).toHaveLength(2_000);
    expect(result.selectedCount).toBe(2);
    expect(
      result.items.slice(0, result.selectedCount).map((app) => app.packageName),
    ).toEqual(["com.example.app0010", "com.example.app0005"]);
  });

  it("searches package names case-insensitively and applies user/system filters", () => {
    const apps = indexInstalledApps([
      {
        packageName: "com.user.zebra",
        label: "Zebra",
        isSystem: false,
        enabled: true,
      },
      {
        packageName: "com.android.alpha",
        label: "Alpha",
        isSystem: true,
        enabled: true,
      },
      {
        packageName: "com.user.beta",
        label: "Beta",
        isSystem: false,
        enabled: true,
      },
    ]);

    expect(
      filterInstalledApps(apps, "system", "COM.ANDROID", new Set()).items.map(
        (app) => app.packageName,
      ),
    ).toEqual(["com.android.alpha"]);
    expect(
      filterInstalledApps(apps, "user", " beta ", new Set(["com.user.beta"])),
    ).toMatchObject({
      selectedCount: 1,
      items: [{ packageName: "com.user.beta" }],
    });
  });
});
