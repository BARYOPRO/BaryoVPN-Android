import { NativeModule, requireOptionalNativeModule } from "expo-modules-core";

import type {
  DeviceDiagnostics,
  NativeAcceptedResult,
  NativeLogEntry,
  NativeVpnStatus,
  PermissionResult,
} from "./BaryoVpnNative.types";
import type { InstalledApp } from "@/lib/vpn/types";

type NetworkTransport =
  | "wifi"
  | "mobile"
  | "ethernet"
  | "other"
  | "none"
  | "unknown";
export type NetworkStateSnapshot = {
  connected: boolean;
  validated: boolean;
  transport: NetworkTransport;
  underlyingTransport?: NetworkTransport;
  wifiConnected?: boolean;
  mobileConnected?: boolean;
  ethernetConnected?: boolean;
  localAddress?: string | null;
};
type BaryoVpnNativeEvents = {
  networkStateChanged: (snapshot: NetworkStateSnapshot) => void;
};

declare class BaryoVpnNativeModule extends NativeModule<BaryoVpnNativeEvents> {
  requestPermissionAsync(): Promise<PermissionResult>;
  getInstalledAppsAsync(): Promise<InstalledApp[]>;
  getActiveNetworkTypeAsync(): Promise<"wifi" | "mobile" | "other" | "none">;
  getNetworkStateAsync(): Promise<NetworkStateSnapshot>;
  getLocalNetworkAddressAsync(): Promise<string | null>;
  openTetheringSettingsAsync(): Promise<void>;
  testDnsResolversAsync(
    serversJson: string,
    timeoutMs: number,
  ): Promise<string>;
  getIncomingConfigAsync(): Promise<{
    value: string;
    mimeType?: string | null;
  } | null>;
  hasIncomingConfigAsync(): Promise<boolean>;
  configureSubscriptionRefreshAsync(
    enabled: boolean,
    intervalMinutes: number,
    wifiOnly: boolean,
    sources: string,
  ): Promise<NativeAcceptedResult & { minimumIntervalMinutes: number }>;
  getScheduledSubscriptionRefreshAsync(
    sourceId: string,
  ): Promise<string | null>;
  acknowledgeScheduledSubscriptionRefreshAsync(sourceId: string): Promise<void>;
  encryptBackupAsync(plaintext: string, password: string): Promise<string>;
  decryptBackupAsync(encoded: string, password: string): Promise<string>;
  startVpnAsync(
    xrayConfig: string,
    options: string,
    fallbackChain?: string,
  ): Promise<NativeAcceptedResult>;
  stopVpnAsync(): Promise<NativeAcceptedResult>;
  validateConfigAsync(xrayConfig: string): Promise<string>;
  testProfileAsync(xrayConfig: string): Promise<string>;
  pingProfileAsync(
    xrayConfig: string,
    url: string,
    expectedStatus: number,
    timeoutSeconds: number,
  ): Promise<string>;
  pingActiveAsync(
    url: string,
    expectedStatus: number,
    timeoutSeconds: number,
    mode?: "vpn" | "proxy",
  ): Promise<string>;
  cancelPing(): void;
  saveSecretAsync(key: string, value: string): Promise<void>;
  saveSecretsBatchAsync(entriesJson: string): Promise<void>;
  getSecretAsync(key: string): Promise<string | null>;
  deleteSecretAsync(key: string): Promise<void>;
  setStartOnBootAsync(
    enabled: boolean,
    xrayConfig: string | null,
    options: string | null,
  ): Promise<void>;
  configureAppTriggerAsync(
    enabled: boolean,
    xrayConfig: string | null,
    options: string | null,
  ): Promise<NativeAcceptedResult>;
  openAppUsageSettingsAsync(): Promise<void>;
  configureVpnScheduleAsync(
    enabled: boolean,
    onMinutes: number,
    offMinutes: number,
    xrayConfig: string | null,
    options: string | null,
  ): Promise<NativeAcceptedResult>;
  configureSmartPauseAsync(
    resumeAt: number,
    xrayConfig: string,
    options: string,
  ): Promise<NativeAcceptedResult>;
  cancelSmartPauseAsync(): Promise<NativeAcceptedResult>;
  getSmartPauseAsync(): Promise<{ active: boolean; resumeAt: number }>;
  canScheduleExactAlarmsAsync(): Promise<boolean>;
  openScheduleExactAlarmSettingsAsync(): Promise<void>;
  openAndroidVpnSettingsAsync(): Promise<void>;
  openApkInstallerAsync(contentUri: string): Promise<NativeAcceptedResult>;
  sha256FileAsync(fileUri: string): Promise<string>;
  showUpdateNotificationAsync(
    version: string,
    body: string,
  ): Promise<{ posted: boolean; notificationsPermissionRequired: boolean }>;
  requestBatteryOptimizationExemptionAsync(): Promise<NativeAcceptedResult>;
  getInstalledApkInfoAsync(): Promise<{
    apkAbis: string[];
    deviceAbis: string[];
    device64Abis: string[];
    apkSizeBytes: number;
  }>;
  getDeviceDiagnosticsAsync(): Promise<DeviceDiagnostics>;
  getStatus(): NativeVpnStatus;
  getLogs(): NativeLogEntry[];
  clearLogs(): void;
}

const unavailable = () =>
  new Error(
    "Baryo VPN native runtime is unavailable. Install the current Android release APK, not Expo Go or a debug build without Metro.",
  );

const unavailableModule: BaryoVpnNativeModule = {
  requestPermissionAsync: async () => {
    throw unavailable();
  },
  getInstalledAppsAsync: async () => {
    throw unavailable();
  },
  getActiveNetworkTypeAsync: async () => {
    throw unavailable();
  },
  getNetworkStateAsync: async () => {
    throw unavailable();
  },
  getLocalNetworkAddressAsync: async () => {
    throw unavailable();
  },
  openTetheringSettingsAsync: async () => {
    throw unavailable();
  },
  testDnsResolversAsync: async () => {
    throw unavailable();
  },
  getIncomingConfigAsync: async () => {
    throw unavailable();
  },
  hasIncomingConfigAsync: async () => false,
  configureSubscriptionRefreshAsync: async () => {
    throw unavailable();
  },
  getScheduledSubscriptionRefreshAsync: async () => {
    throw unavailable();
  },
  acknowledgeScheduledSubscriptionRefreshAsync: async () => {
    throw unavailable();
  },
  encryptBackupAsync: async () => {
    throw unavailable();
  },
  decryptBackupAsync: async () => {
    throw unavailable();
  },
  startVpnAsync: async () => {
    throw unavailable();
  },
  stopVpnAsync: async () => {
    throw unavailable();
  },
  configureAppTriggerAsync: async () => {
    throw unavailable();
  },
  openAppUsageSettingsAsync: async () => {
    throw unavailable();
  },
  configureVpnScheduleAsync: async () => {
    throw unavailable();
  },
  configureSmartPauseAsync: async () => {
    throw unavailable();
  },
  cancelSmartPauseAsync: async () => {
    throw unavailable();
  },
  getSmartPauseAsync: async () => ({ active: false, resumeAt: 0 }),
  canScheduleExactAlarmsAsync: async () => false,
  openScheduleExactAlarmSettingsAsync: async () => {
    throw unavailable();
  },
  validateConfigAsync: async () => {
    throw unavailable();
  },
  testProfileAsync: async () => {
    throw unavailable();
  },
  pingProfileAsync: async () => {
    throw unavailable();
  },
  pingActiveAsync: async () => {
    throw unavailable();
  },
  cancelPing: () => undefined,
  saveSecretAsync: async () => {
    throw unavailable();
  },
  saveSecretsBatchAsync: async () => {
    throw unavailable();
  },
  getSecretAsync: async () => {
    throw unavailable();
  },
  deleteSecretAsync: async () => {
    throw unavailable();
  },
  setStartOnBootAsync: async () => {
    throw unavailable();
  },
  openAndroidVpnSettingsAsync: async () => {
    throw unavailable();
  },
  openApkInstallerAsync: async () => {
    throw unavailable();
  },
  sha256FileAsync: async () => {
    throw unavailable();
  },
  showUpdateNotificationAsync: async () => {
    throw unavailable();
  },
  requestBatteryOptimizationExemptionAsync: async () => {
    throw unavailable();
  },
  getInstalledApkInfoAsync: async () => {
    throw unavailable();
  },
  getDeviceDiagnosticsAsync: async () => {
    throw unavailable();
  },
  getStatus: () => ({
    state: "error",
    stopPending: false,
    profileName: "",
    error: "Native runtime unavailable",
    startedAt: 0,
    downloadBytes: 0,
    uploadBytes: 0,
    downloadRate: 0,
    uploadRate: 0,
    totalDownloadBytes: 0,
    totalUploadBytes: 0,
    trafficSessionId: "",
    trafficSampledAt: 0,
    trafficAvailable: false,
    trafficRateReady: false,
    trafficSource: "unavailable",
    logRevision: 0,
    gatewayConfigured: false,
    gatewayConnectionsAvailable: false,
    gatewayClientAddresses: [],
    gatewaySocketSampledAt: 0,
    gatewayTrafficAvailable: false,
    gatewayTrafficSampledAt: 0,
  }),
  getLogs: () => [],
  clearLogs: () => undefined,
} as unknown as BaryoVpnNativeModule;

// Optional resolution prevents a missing or stale autolinked module from crashing JS before the first screen renders.
export default requireOptionalNativeModule<BaryoVpnNativeModule>(
  "BaryoVpnNative",
) ?? unavailableModule;
