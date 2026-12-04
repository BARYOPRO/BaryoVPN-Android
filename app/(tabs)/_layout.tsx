import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { Tabs, usePathname, useRouter } from "expo-router";
import { useEffect } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { HapticTab } from "@/components/haptic-tab";
import { useColors } from "@/hooks/use-colors";
import { useVpnSettings } from "@/lib/vpn/VpnProvider";

type IconName = keyof typeof MaterialIcons.glyphMap;

type TabItem = {
  name: "index" | "servers" | "activity" | "settings" | "controls" | "proxy";
  title: string;
  icon: IconName;
  accent: string;
};

const TABS: TabItem[] = [
  { name: "index", title: "Home", icon: "shield", accent: "#2563EB" },
  { name: "servers", title: "Servers", icon: "dns", accent: "#0D9488" },
  { name: "activity", title: "Activity", icon: "insights", accent: "#7C3AED" },
  { name: "controls", title: "Controls", icon: "tune", accent: "#E11D48" },
  { name: "settings", title: "Settings", icon: "settings", accent: "#D97706" },
  { name: "proxy", title: "Proxy", icon: "lan", accent: "#0891B2" },
];

const PILL_WIDTH = 56;
const PILL_HEIGHT = 32;

function TabIcon({
  icon,
  accent,
  focused,
  inactive,
}: {
  icon: IconName;
  accent: string;
  focused: boolean;
  inactive: string;
}) {
  return (
    <View
      style={{
        alignItems: "center",
        backgroundColor: focused ? `${accent}1F` : "transparent",
        borderRadius: PILL_HEIGHT / 2,
        height: PILL_HEIGHT,
        justifyContent: "center",
        width: PILL_WIDTH,
      }}
    >
      <MaterialIcons
        name={icon}
        size={focused ? 23 : 22}
        color={focused ? accent : inactive}
      />
    </View>
  );
}

export default function TabLayout() {
  const colors = useColors();
  const { settings } = useVpnSettings();
  const pathname = usePathname();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const bottomPadding = Platform.OS === "web" ? 12 : Math.max(insets.bottom, 8);
  const inactive = colors.muted;

  useEffect(() => {
    if (settings.mode === "vpn" && pathname === "/proxy") {
      router.replace("/" as never);
    }
  }, [pathname, router, settings.mode]);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        lazy: true,
        freezeOnBlur: true,
        animation: "none",
        tabBarButton: HapticTab,
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: colors.foreground,
        tabBarInactiveTintColor: inactive,
        tabBarItemStyle: { flex: 1, minWidth: 0, paddingTop: 6 },
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: colors.border,
          borderTopLeftRadius: 24,
          borderTopRightRadius: 24,
          height: 66 + bottomPadding,
          paddingHorizontal: 6,
          paddingBottom: bottomPadding,
          paddingTop: 4,
          elevation: 12,
          shadowColor: "#0B1220",
          shadowOffset: { width: 0, height: -6 },
          shadowOpacity: 0.12,
          shadowRadius: 16,
        },
      }}
    >
      {TABS.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: tab.title,
            href:
              tab.name === "proxy" && settings.mode !== "proxy"
                ? null
                : undefined,
            tabBarIcon: ({ focused }) => (
              <TabIcon
                icon={tab.icon}
                accent={tab.accent}
                focused={focused}
                inactive={inactive}
              />
            ),
            tabBarLabel: ({ focused }) => (
              <Text
                style={{
                  color: focused ? tab.accent : inactive,
                  fontSize: 11,
                  fontWeight: focused ? "800" : "600",
                  letterSpacing: 0.2,
                  marginTop: 2,
                }}
              >
                {tab.title}
              </Text>
            ),
          }}
        />
      ))}
    </Tabs>
  );
}
