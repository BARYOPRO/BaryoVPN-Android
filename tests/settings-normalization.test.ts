import { describe, expect, it } from "vitest";

import {
  needsSettingsMigration,
  normalizePersistedSettings,
} from "../lib/vpn/settings-normalization";
import { DEFAULT_SETTINGS } from "../lib/vpn/types";

describe("persisted settings normalization", () => {
  it("uses Purple as the first-install accent default", () => {
    const next = normalizePersistedSettings({});
    expect(DEFAULT_SETTINGS.accentTheme).toBe("purple");
    expect(next.accentTheme).toBe("purple");
  });

  it("preserves only explicit Gateway UDP booleans and leaves legacy values on global fallback", () => {
    const legacy = normalizePersistedSettings({ enableUdp: false });
    expect(legacy.hotspotGatewayUdpEnabled).toBeUndefined();
    const enabled = normalizePersistedSettings({ hotspotGatewayUdpEnabled: true });
    expect(enabled.hotspotGatewayUdpEnabled).toBe(true);
    const invalid = normalizePersistedSettings({
      hotspotGatewayUdpEnabled: "false" as never,
    });
    expect(invalid.hotspotGatewayUdpEnabled).toBeUndefined();
  });

  it("fails closed when an old bypass state conflicts with strict protection", () => {
    const next = normalizePersistedSettings({
      ...DEFAULT_SETTINGS,
      appearanceThemeVersion: 1,
      allowBypass: true,
      bypassPrivateNetworks: true,
      strictLeakProtection: true,
      killSwitch: false,
      webTurboMode: "balanced",
    });
    expect(next.allowBypass).toBe(false);
    expect(next.bypassPrivateNetworks).toBe(false);
    expect(next.strictLeakProtection).toBe(true);
    expect(
      needsSettingsMigration(
        { allowBypass: true, bypassPrivateNetworks: true },
        next,
      ),
    ).toBe(true);
  });

  it("does not enable the newly introduced Web Turbo mode for legacy settings", () => {
    const next = normalizePersistedSettings({
      theme: "dark",
      accentTheme: "blue",
      appearanceThemeVersion: 1,
    });
    expect(next.webTurboMode).toBe("off");
    expect(next.theme).toBe("dark");
    expect(next.accentTheme).toBe("blue");
    expect(needsSettingsMigration({ appearanceThemeVersion: 1 }, next)).toBe(
      true,
    );
  });

  it("preserves an explicit Dark theme even before the appearance marker exists", () => {
    const next = normalizePersistedSettings({ theme: "dark" });
    expect(next.theme).toBe("dark");
    expect(next.appearanceThemeVersion).toBe(1);
  });

  it("preserves Midnight Aurora as a valid accent theme", () => {
    const next = normalizePersistedSettings({
      appearanceThemeVersion: 1,
      accentTheme: "aurora",
    });
    expect(next.accentTheme).toBe("aurora");
  });

  it("falls back safely when a persisted accent theme is invalid", () => {
    const next = normalizePersistedSettings({
      appearanceThemeVersion: 1,
      accentTheme: "not-a-real-theme" as never,
    });
    expect(next.accentTheme).toBe("purple");
  });

  it("fails closed when legacy settings omit the newer strict-protection field", () => {
    const next = normalizePersistedSettings({
      allowBypass: true,
      bypassPrivateNetworks: true,
      killSwitch: false,
    });
    expect(next.strictLeakProtection).toBe(true);
    expect(next.allowBypass).toBe(false);
    expect(next.bypassPrivateNetworks).toBe(false);
  });

  it("keeps an explicit compatible bypass state and migrates appearance only once", () => {
    const saved = {
      ...DEFAULT_SETTINGS,
      appearanceThemeVersion: 1,
      strictLeakProtection: false,
      allowBypass: true,
      bypassPrivateNetworks: true,
      killSwitch: false,
      webTurboMode: "maximum" as const,
    };
    const next = normalizePersistedSettings(saved);
    expect(next.allowBypass).toBe(true);
    expect(next.bypassPrivateNetworks).toBe(true);
    expect(next.webTurboMode).toBe("maximum");
    expect(next.theme).toBe(saved.theme);
    expect(next.accentTheme).toBe(saved.accentTheme);
  });
});
