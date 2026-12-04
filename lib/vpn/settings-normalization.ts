import type { AccentTheme, VpnSettings } from "./types";
import { DEFAULT_SETTINGS } from "./types";

const ACCENT_THEMES: readonly AccentTheme[] = [
  "red",
  "blue",
  "orange",
  "yellow",
  "purple",
  "aurora",
  "fusion",
  "retro",
];

function isAccentTheme(value: unknown): value is AccentTheme {
  return typeof value === "string" && ACCENT_THEMES.includes(value as AccentTheme);
}

/**
 * Converts persisted settings into a state the UI and native runtime can both
 * honor. This function deliberately fails closed for incompatible bypass
 * combinations instead of showing a switch that the runtime will ignore.
 */
export function normalizePersistedSettings(
  saved: Partial<VpnSettings>,
): VpnSettings {
  const strictLeakProtection = saved.strictLeakProtection ?? true;
  const theme =
    saved.theme === "dark" || saved.theme === "light" || saved.theme === "system"
      ? saved.theme
      : DEFAULT_SETTINGS.theme;
  const accentTheme = isAccentTheme(saved.accentTheme)
    ? saved.accentTheme
    : "purple";
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    theme,
    accentTheme,
    hotspotGatewayUdpEnabled:
      typeof saved.hotspotGatewayUdpEnabled === "boolean"
        ? saved.hotspotGatewayUdpEnabled
        : undefined,
    videoTurboSafe: true,
    allowBypass:
      saved.allowBypass === true &&
      strictLeakProtection === false &&
      saved.killSwitch !== true,
    bypassPrivateNetworks:
      saved.bypassPrivateNetworks === true && strictLeakProtection === false,
    // Web Turbo was introduced after the original settings schema. Existing
    // users keep the old transport behavior until they explicitly opt in.
    ...(saved.webTurboMode === undefined
      ? { webTurboMode: "off" as const }
      : {}),
    appearanceThemeVersion: 1,
  };
}

export function needsSettingsMigration(
  saved: Partial<VpnSettings>,
  next: VpnSettings,
): boolean {
  return (
    saved.appearanceThemeVersion !== 1 ||
    saved.webTurboMode === undefined ||
    saved.allowBypass !== next.allowBypass ||
    saved.bypassPrivateNetworks !== next.bypassPrivateNetworks
  );
}
