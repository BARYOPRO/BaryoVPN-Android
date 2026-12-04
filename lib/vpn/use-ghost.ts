import { useCallback, useState } from "react";
import { Alert } from "react-native";

import { ghostLevel, type GhostLevel } from "./privacy";
import { useVpn, useVpnConnectionState } from "./VpnProvider";

/**
 * Single entry point for switching Ghost Mode so the dashboard and Settings
 * behave identically and ask for consent in the same situations.
 */
export function useGhostMode(): {
  enabled: boolean;
  level: GhostLevel;
  busy: boolean;
  toggle: (enabled: boolean) => void;
} {
  const { settings, updateSettings } = useVpn();
  const status = useVpnConnectionState();
  const [busy, setBusy] = useState(false);

  const apply = useCallback(
    async (enabled: boolean) => {
      setBusy(true);
      try {
        await updateSettings({ ghostMode: enabled });
      } catch (error) {
        Alert.alert(
          "Ghost Mode could not be changed",
          error instanceof Error ? error.message : "Please try again.",
        );
      } finally {
        setBusy(false);
      }
    },
    [updateSettings],
  );

  const toggle = useCallback(
    (enabled: boolean) => {
      if (busy) return;
      if (!enabled) {
        void apply(false);
        return;
      }
      const reconnect =
        status.state === "connected" || status.state === "connecting"
          ? "\n\nReconnect once to apply it to the running tunnel."
          : "";
      const pausesTrigger = settings.appTriggerEnabled === true;
      Alert.alert(
        "Turn on Ghost Mode?",
        [
          "While it is on, Baryo applies a stricter privacy profile without changing your saved settings:",
          "• Every app goes through the VPN (per-app exclusions are ignored)",
          "• Kill Switch is forced on, so a dropped tunnel never falls back to your real connection",
          "• DNS is encrypted and resolved through the tunnel, never your ISP",
          "• IPv6 leaks and Android bypass are blocked",
          pausesTrigger ? "• App Trigger will be paused" : "",
          "Normal browsing, streaming and downloads keep working.",
        ]
          .filter(Boolean)
          .join("\n") + reconnect,
        [
          { text: "Cancel", style: "cancel" },
          { text: "Turn on", onPress: () => void apply(true) },
        ],
      );
    },
    [apply, busy, settings.appTriggerEnabled, status.state],
  );

  return {
    enabled: settings.ghostMode === true,
    level: ghostLevel(settings),
    busy,
    toggle,
  };
}
