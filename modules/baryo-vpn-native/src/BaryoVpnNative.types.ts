import type { StyleProp, ViewStyle } from "react-native";

export type VpnState =
  | "disconnected"
  | "disconnecting"
  | "connecting"
  | "connected"
  | "error";

export type NativeVpnStatus = {
  state: VpnState;
  stopPending: boolean;
  profileName: string;
  error: string;
  startedAt: number;
  downloadBytes: number;
  uploadBytes: number;
  downloadRate: number;
  uploadRate: number;
  totalDownloadBytes: number;
  totalUploadBytes: number;
  trafficSessionId: string;
  trafficSampledAt: number;
  trafficAvailable: boolean;
  trafficRateReady: boolean;
  trafficSource:
    | "xray"
    | "xray-inbound"
    | "android-uid"
    | "device-total"
    | "unavailable";
  logRevision: number;
  gatewayConfigured?: boolean;
  gatewayConnectionsAvailable?: boolean;
  gatewayActiveConnections?: number;
  gatewayClientAddresses?: string[];
  gatewaySessionsByPort?: Record<string, number>;
  gatewayClientAddressesByPort?: Record<string, string[]>;
  gatewaySocketPartial?: boolean;
  gatewaySocketFamilies?: string[];
  gatewaySocketSampledAt?: number;
  gatewaySocketIssue?: string;
  gatewayHttpDownlinkBytes?: number;
  gatewayHttpUplinkBytes?: number;
  gatewaySocksDownlinkBytes?: number;
  gatewaySocksUplinkBytes?: number;
  gatewayTrafficAvailable?: boolean;
  gatewayTrafficSampledAt?: number;
};

export type NativeLogEntry = {
  id: string;
  timestamp: number;
  level: "info" | "warn" | "error";
  message: string;
};

export type PermissionResult = { granted: boolean };
export type NativeAcceptedResult = {
  accepted: boolean;
  requiresUnknownSources?: boolean;
};
export type DeviceDiagnostics = {
  manufacturer: string;
  model: string;
  androidVersion: string;
  apiLevel: number;
  vpnPermissionGranted: boolean;
  notificationsEnabled: boolean;
  batteryOptimizationIgnored: boolean;
  startOnBootEnabled: boolean;
  bootProfileReady: boolean;
};

// Kept only to satisfy the Expo module scaffold. Baryo VPN does not render a native view.
export type BaryoVpnNativeViewProps = {
  url: string;
  onLoad: (event: { nativeEvent: { url: string } }) => void;
  style?: StyleProp<ViewStyle>;
};
