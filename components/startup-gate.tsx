import { type ReactNode, useEffect, useRef } from "react";
import { View } from "react-native";
import { usePathname, useRouter } from "expo-router";

import { useVpn } from "@/lib/vpn/VpnProvider";
import { startupDestinationPath } from "@/lib/vpn/startup";

/**
 * Routes immediately without an app-branded splash/loading page. Once saved
 * preferences are ready, the saved startup destination is applied to the root.
 */
export function StartupGate({ children }: { children: ReactNode }) {
  const { settings, loaded } = useVpn();
  const router = useRouter();
  const pathname = usePathname();
  const appliedStartupDestination = useRef(false);
  const startupDestination = startupDestinationPath(
    settings.startupDestination,
    settings.mode,
  );

  useEffect(() => {
    if (!loaded) {
      appliedStartupDestination.current = false;
      return;
    }
    if (
      appliedStartupDestination.current ||
      (pathname !== "/" && pathname !== "/index")
    ) {
      return;
    }

    appliedStartupDestination.current = true;
    if (startupDestination !== "/") router.replace(startupDestination as never);
  }, [loaded, pathname, router, startupDestination]);

  return <View style={{ flex: 1 }}>{children}</View>;
}
