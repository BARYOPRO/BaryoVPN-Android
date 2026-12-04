import "@/global.css";
import { router, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Linking, Platform, Text } from "react-native";
import "@/lib/_core/nativewind-pressable";
import { AppErrorBoundary } from "../components/app-error-boundary";
import { StartupGate } from "../components/startup-gate";
import { ThemeProvider } from "@/lib/theme-provider";
import { VpnProvider } from "@/lib/vpn/VpnProvider";
import BaryoVpnNative from "@/modules/baryo-vpn-native/src/BaryoVpnNativeModule";
import {
  SafeAreaFrameContext,
  SafeAreaInsetsContext,
  SafeAreaProvider,
  initialWindowMetrics,
} from "react-native-safe-area-context";
import type { EdgeInsets, Metrics, Rect } from "react-native-safe-area-context";

import {
  initManusRuntime,
  subscribeSafeAreaInsets,
} from "@/lib/_core/manus-runtime";

const DEFAULT_WEB_INSETS: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 };
const DEFAULT_WEB_FRAME: Rect = { x: 0, y: 0, width: 0, height: 0 };

// Keep the product's compact layout stable on devices with a large Android
// accessibility font setting. Individual screens can still opt into a larger
// multiplier when a11y-critical copy requires it.
const TextWithDefaults = Text as typeof Text & {
  defaultProps?: { maxFontSizeMultiplier?: number };
};
TextWithDefaults.defaultProps = {
  ...TextWithDefaults.defaultProps,
  maxFontSizeMultiplier: 1,
};

export const unstable_settings = {
  anchor: "(tabs)",
};

export default function RootLayout() {
  const initialInsets = initialWindowMetrics?.insets ?? DEFAULT_WEB_INSETS;
  const initialFrame = initialWindowMetrics?.frame ?? DEFAULT_WEB_FRAME;

  const [insets, setInsets] = useState<EdgeInsets>(initialInsets);
  const [frame, setFrame] = useState<Rect>(initialFrame);

  // The preview bridge is web-only. Native startup must not depend on browser APIs.
  useEffect(() => {
    if (Platform.OS === "web") initManusRuntime();
  }, []);

  const handleSafeAreaUpdate = useCallback((metrics: Metrics) => {
    setInsets(metrics.insets);
    setFrame(metrics.frame);
  }, []);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    const unsubscribe = subscribeSafeAreaInsets(handleSafeAreaUpdate);
    return () => unsubscribe();
  }, [handleSafeAreaUpdate]);

  // Android sends Telegram/file-manager Open-with actions through the Linking
  // bridge. Route only supported configuration URIs; ordinary web links remain
  // untouched and continue opening in the browser.
  useEffect(() => {
    if (Platform.OS === "web") return;
    let active = true;
    const openPendingImport = () => {
      void BaryoVpnNative.hasIncomingConfigAsync()
        .then((pending: boolean) => {
          if (active && pending) router.replace("/import" as never);
        })
        .catch(() => undefined);
    };
    const subscription = Linking.addEventListener("url", openPendingImport);
    openPendingImport();
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  // Ensure minimum 8px padding for top and bottom on mobile
  const providerInitialMetrics = useMemo(() => {
    const metrics = initialWindowMetrics ?? {
      insets: initialInsets,
      frame: initialFrame,
    };
    return {
      ...metrics,
      insets: {
        ...metrics.insets,
        top: Math.max(metrics.insets.top, 16),
        bottom: Math.max(metrics.insets.bottom, 12),
      },
    };
  }, [initialInsets, initialFrame]);

  const content = (
    <AppErrorBoundary>
      <StartupGate>
        {/* Default to hiding native headers so raw route segments don't appear (e.g. "(tabs)", "products/[id]"). */}
        {/* If a screen needs the native header, explicitly enable it and set a human title via Stack.Screen options. */}
        {/* in order for ios apps tab switching to work properly, use presentation: "fullScreenModal" for login page, whenever you decide to use presentation: "modal*/}
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="import" options={{ presentation: "modal" }} />
          <Stack.Screen name="editor" options={{ presentation: "modal" }} />
          <Stack.Screen
            name="subscription"
            options={{ presentation: "modal" }}
          />
          <Stack.Screen name="backup" options={{ presentation: "modal" }} />
          <Stack.Screen name="hotspot" options={{ presentation: "card" }} />
          <Stack.Screen name="oauth/callback" />
        </Stack>
        <StatusBar style="auto" />
      </StartupGate>
    </AppErrorBoundary>
  );

  const shouldOverrideSafeArea = Platform.OS === "web";

  if (shouldOverrideSafeArea) {
    return (
      <ThemeProvider>
        <SafeAreaProvider initialMetrics={providerInitialMetrics}>
          <SafeAreaFrameContext.Provider value={frame}>
            <SafeAreaInsetsContext.Provider value={insets}>
              <VpnProvider>{content}</VpnProvider>
            </SafeAreaInsetsContext.Provider>
          </SafeAreaFrameContext.Provider>
        </SafeAreaProvider>
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider>
      <SafeAreaProvider initialMetrics={providerInitialMetrics}>
        <VpnProvider>{content}</VpnProvider>
      </SafeAreaProvider>
    </ThemeProvider>
  );
}
