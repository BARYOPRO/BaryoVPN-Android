import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Alert,
  AppState,
  InteractionManager,
  Platform,
  useColorScheme,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import BaryoVpnNative from "@/modules/baryo-vpn-native/src/BaryoVpnNativeModule";
import { useThemeContext } from "@/lib/theme-provider";

import { buildXrayConfig, nativeOptions } from "./config-builder";
import type { DnaProfile } from "./dna";
import {
  decryptBackup,
  decryptBaryoVpnTransfer,
  serializeBackup,
  serializeBaryoVpnTransfer,
  type BaryoBackup,
  type BaryoVpnTransfer,
} from "./backup";
import { fetchOutlineAccessKey, outlineSourceFromOutbound } from "./outline";
import { resolveNetworkProfile } from "./network-profiles";
import {
  diffSubscriptionProfiles,
  type SubscriptionDiff,
} from "./profile-intelligence";
import {
  indexProfiles,
  resolveSelectedProfileId,
  resolveSubscriptionRefreshSelection,
} from "./selection";
import {
  createSubscription,
  createSubscriptionRestorePoint,
  deleteProfiles,
  deleteSubscription,
  getSecureOutbound,
  getHotspotGatewayPassword,
  getSubscriptionUrl,
  loadProfileTransport,
  loadProfiles,
  loadSelectedProfileId,
  loadSettings,
  loadSubscriptions,
  markProfileSeen,
  persistSelectedProfileId,
  persistSettings,
  protectedProfileBlockReason,
  recordProtectedUsage,
  recordSubscriptionFailure,
  restoreSubscriptionRestorePoint,
  saveImportedProfiles,
  setSubscriptionProfileCount,
  setSubscriptionQuota,
  renameProfile,
  renameSubscription,
  replaceSubscriptionProfiles,
  saveImportedProfile,
  setDefaultProfile,
  updateProfileEndpoint,
  updateProfileFallbackChain,
  updateProfileNetworkPolicy,
  updateProfileTest,
  updateProfileTransport,
  updateSubscription,
  updateSubscriptionPolicy,
} from "./store";
import {
  fetchSubscription,
  normalizeSubscriptionUrl,
  parseSubscriptionPayload,
} from "./subscriptions";
import type {
  ConnectionLog,
  ConnectionOrigin,
  ConnectionStatus,
  ImportedProfile,
  ProtectedSharePolicy,
  ServerProfile,
  SubscriptionParseResult,
  SubscriptionSource,
  VpnSettings,
} from "./types";
import { DEFAULT_SETTINGS, EMPTY_STATUS } from "./types";
import { normalizePingExpectedStatus, normalizePingUrl } from "./ping";
import { resolvePingRoute } from "./ping-routing";
import { withReliabilityTimeout } from "./reliability";
import type { TransportEditorState } from "./transport-editor";
import { normalizeAppPackages, validateAppRouting } from "./app-routing";
import { formatError } from "../../shared/_core/errors";
import {
  flushProtectedUsageSafely,
  restoreProtectedUsagePending,
} from "./protected-usage-retry";

const NATIVE_STOP_TIMEOUT_MS = 12_000;

function sameAppPackageSet(left: string[], right: string[]): boolean {
  if (left.length !== right.length) return false;
  const normalizedLeft = new Set(normalizeAppPackages(left));
  const normalizedRight = new Set(normalizeAppPackages(right));
  if (normalizedLeft.size !== normalizedRight.size) return false;
  for (const packageName of normalizedLeft) {
    if (!normalizedRight.has(packageName)) return false;
  }
  return true;
}

async function waitForNativeStopCompletion(timeoutMs = NATIVE_STOP_TIMEOUT_MS) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const nativeStatus = BaryoVpnNative.getStatus();
    if (nativeStatus.state === "disconnected" && !nativeStatus.stopPending)
      return;
    await new Promise<void>((resolve) => setTimeout(resolve, 120));
  }
  throw new Error(
    "Android has not confirmed that the VPN tunnel stopped. A new connection was not started.",
  );
}

type VpnContextValue = {
  loaded: boolean;
  startupError: boolean;
  retryStartup: () => void;
  profiles: ServerProfile[];
  subscriptions: SubscriptionSource[];
  refreshingSubscriptionId: string | null;
  selectedId: string | null;
  settings: VpnSettings;
  connectionOrigin: ConnectionOrigin | null;
  selectedProfile: ServerProfile | null;
  selectProfile: (id: string) => Promise<void>;
  markProfileSeen: (id: string) => Promise<void>;
  importProfiles: (profiles: ImportedProfile[]) => Promise<void>;
  removeProfile: (id: string) => Promise<void>;
  removeProfiles: (ids: string[]) => Promise<void>;
  rename: (id: string, name: string) => Promise<void>;
  duplicateProfile: (id: string) => Promise<ServerProfile>;
  updateEndpoint: (id: string, host: string, port: number) => Promise<void>;
  loadTransport: (id: string) => Promise<TransportEditorState>;
  updateTransport: (id: string, state: TransportEditorState) => Promise<void>;
  setNetworkPolicy: (
    id: string,
    policy: import("./types").NetworkPolicy,
  ) => Promise<void>;
  setFallbackChain: (id: string, fallbackProfileIds: string[]) => Promise<void>;
  makeDefault: (id: string) => Promise<void>;
  addSubscription: (
    name: string,
    url: string,
  ) => Promise<{ id: string; result: SubscriptionParseResult }>;
  refreshSubscription: (
    id: string,
  ) => Promise<
    SubscriptionParseResult & { added: number; diff: SubscriptionDiff }
  >;
  removeSubscription: (id: string) => Promise<void>;
  restoreSubscription: (id: string) => Promise<void>;
  updateSubscriptionPolicy: (
    id: string,
    patch: Pick<
      SubscriptionSource,
      "wifiOnlyRefresh" | "allowFallback" | "includeInRecommendations"
    >,
  ) => Promise<void>;
  renameSubscription: (id: string, name: string) => Promise<void>;
  updateSubscriptionSource: (
    id: string,
    name: string,
    url: string,
  ) => Promise<void>;
  test: (profile: ServerProfile) => Promise<number | undefined>;
  cancelPing: () => void;
  connect: (
    modeOverride?: VpnSettings["mode"],
    options?: { settingsOverride?: Partial<VpnSettings> },
  ) => Promise<void>;
  activateDna: (dna: DnaProfile) => Promise<boolean>;
  connectViaDna: (dna: DnaProfile) => Promise<boolean>;
  disconnect: () => Promise<void>;
  updateSettings: (patch: Partial<VpnSettings>) => Promise<void>;
  openAndroidVpnSettings: () => Promise<void>;
  requestBatteryOptimizationExemption: () => Promise<void>;
  smartPause: { resumeAt: number; profileId: string } | null;
  startSmartPause: (minutes: 5 | 10 | 20 | 30) => Promise<void>;
  cancelSmartPause: () => Promise<void>;
  exportBackup: (
    password?: string,
    ids?: string[],
    networkPolicy?: import("./types").NetworkPolicy,
    protectedPolicy?: ProtectedSharePolicy,
  ) => Promise<string>;
  importBackup: (encoded: string, password: string) => Promise<number>;
  exportConfigTransfer: (password?: string) => Promise<string>;
  importConfigTransfer: (encoded: string, password?: string) => Promise<number>;
};

export type VpnRuntimeContextValue = {
  status: ConnectionStatus;
  logs: ConnectionLog[];
  logsLoaded: boolean;
  clearLogs: () => void;
};

export type VpnConnectionStateValue = Pick<
  ConnectionStatus,
  "state" | "stopPending" | "profileName" | "error" | "startedAt"
>;

type VpnDnaContextValue = Pick<
  VpnContextValue,
  "profiles" | "selectedId" | "settings" | "activateDna" | "connectViaDna"
>;
type VpnServersContextValue = Pick<
  VpnContextValue,
  | "profiles"
  | "subscriptions"
  | "refreshingSubscriptionId"
  | "selectedId"
  | "selectProfile"
  | "markProfileSeen"
  | "removeProfile"
  | "removeProfiles"
  | "makeDefault"
  | "duplicateProfile"
  | "test"
  | "cancelPing"
  | "refreshSubscription"
  | "removeSubscription"
  | "addSubscription"
  | "renameSubscription"
  | "updateSubscriptionPolicy"
  | "updateSubscriptionSource"
>;
type VpnSettingsContextValue = Pick<VpnContextValue, "settings">;

const VpnContext = createContext<VpnContextValue | null>(null);
const VpnRuntimeContext = createContext<VpnRuntimeContextValue | null>(null);
const VpnConnectionStateContext = createContext<VpnConnectionStateValue | null>(
  null,
);
const VpnDnaContext = createContext<VpnDnaContextValue | null>(null);
const VpnServersContext = createContext<VpnServersContextValue | null>(null);
const VpnSettingsContext = createContext<VpnSettingsContextValue | null>(null);
const CONNECTION_ORIGIN_STORAGE_KEY = "baryovpn.connection-origin.v1";
const SMART_PAUSE_STORAGE_KEY = "baryovpn.smart-pause.v1";

function parseConnectionOrigin(value: string | null): ConnectionOrigin | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "kind" in parsed &&
      parsed.kind === "dna" &&
      "dnaId" in parsed &&
      typeof parsed.dnaId === "string" &&
      parsed.dnaId.length > 0 &&
      "dnaName" in parsed &&
      typeof parsed.dnaName === "string" &&
      parsed.dnaName.length > 0
    ) {
      return {
        kind: "dna",
        dnaId: parsed.dnaId.slice(0, 160),
        dnaName: parsed.dnaName.slice(0, 120),
      };
    }
  } catch {
    // Invalid or stale metadata must never prevent the VPN UI from starting.
  }
  return null;
}

export function VpnProvider({ children }: { children: React.ReactNode }) {
  const { setColorScheme, setAccentTheme } = useThemeContext();
  const systemScheme = useColorScheme() ?? "light";
  const [loaded, setLoaded] = useState(false);
  const [startupError, setStartupError] = useState(false);
  const [startupRetryToken, setStartupRetryToken] = useState(0);
  const [profiles, setProfiles] = useState<ServerProfile[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionSource[]>([]);
  const [refreshingSubscriptionId, setRefreshingSubscriptionId] = useState<
    string | null
  >(null);
  const refreshInFlight = useRef<Set<string>>(new Set());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [settings, setSettings] = useState<VpnSettings>(DEFAULT_SETTINGS);
  const [status, setStatus] = useState<ConnectionStatus>(EMPTY_STATUS);
  const [connectionOrigin, setConnectionOriginState] =
    useState<ConnectionOrigin | null>(null);
  const [smartPause, setSmartPause] = useState<{
    resumeAt: number;
    profileId: string;
  } | null>(null);
  const smartPauseOperation = useRef(false);
  const connectionOriginRef = useRef<ConnectionOrigin | null>(null);
  const connectionOriginRevision = useRef(0);
  const connectionOriginLoaded = useRef(false);
  const [logs, setLogs] = useState<ConnectionLog[]>([]);
  const [logsLoaded, setLogsLoaded] = useState(Platform.OS !== "android");
  const statusRef = useRef<ConnectionStatus>(EMPTY_STATUS);
  // Native logs can contain up to 240 entries. Track their monotonic revision
  // so the bridge transfers that array only when a new entry was written.
  const lastLogRevision = useRef<number | null>(null);
  const profilesRef = useRef<ServerProfile[]>([]);
  const selectedIdRef = useRef<string | null>(null);
  // Every explicit Stop invalidates any connect operation still doing network,
  // permission or config work. This prevents a late startVpnAsync from turning
  // the tunnel green again after the user has already stopped it.
  const connectionGeneration = useRef(0);
  const stopRequested = useRef(false);
  // Android may report a brief disconnected snapshot while VpnService is
  // accepting startVpnAsync. Keep the dashboard in Connecting during that
  // bounded handoff instead of making the user tap Start repeatedly.
  const connectionStartGraceUntil = useRef(0);
  // Native teardown is asynchronous. Ignore a stale connected snapshot for a
  // short bounded window after an explicit Stop so the UI cannot flip back to
  // Connected while Android is removing the foreground service notification.
  const stopGraceUntil = useRef(0);
  // Auto-start and the dashboard Start action can arrive close together. Keep
  // the expensive permission/config/start pipeline single-flight so a second
  // selection never queues a competing native service start.
  const connectInFlight = useRef<Promise<void> | null>(null);
  const disconnectInFlight = useRef<Promise<void> | null>(null);
  // A rapid Stop/Start of the same profile does not need to re-run the full
  // native Xray schema validation. The cache is deliberately one-entry and is
  // invalidated whenever the generated validation config changes.
  const validatedConfigRef = useRef<string | null>(null);
  // Rapid profile taps are not throttled. They are coalesced into one
  // latest-wins handoff so obsolete selections cannot restart the tunnel after
  // a newer selection has already arrived.
  const autoStartRequest = useRef<{ id: string; revision: number } | null>(
    null,
  );
  const autoStartWorker = useRef<Promise<void> | null>(null);
  const autoStartRevision = useRef(0);
  const dnaOperationInFlight = useRef<Promise<boolean> | null>(null);
  const protectedTrafficRef = useRef<{
    profileId: string;
    sessionId: string;
    bytes: number;
    pendingBytes: number;
    lastFlushedAt: number;
  } | null>(null);
  // AsyncStorage profile usage updates are read-modify-write operations. Keep
  // short traffic deltas in memory and flush periodically instead of rewriting
  // the entire profiles JSON every enforcement tick.
  const protectedUsageEnforcementInFlight = useRef(false);
  const protectedUsageRefreshPending = useRef(false);
  const explicitSelectionForAutoStart = useRef<string | null>(null);
  const scheduleProfileSyncKey = useRef<string | null>(null);
  // Creation is keyed by normalized URL so a fast double-tap or a retry while
  // a prior scan is still resolving cannot make duplicate source records.
  const pendingSubscriptionAdds = useRef(
    new Map<string, Promise<{ id: string; result: SubscriptionParseResult }>>(),
  );

  const updateConnectionOrigin = useCallback(
    (origin: ConnectionOrigin | null) => {
      connectionOriginRevision.current += 1;
      connectionOriginRef.current = origin;
      setConnectionOriginState(origin);
      const write = origin
        ? AsyncStorage.setItem(
            CONNECTION_ORIGIN_STORAGE_KEY,
            JSON.stringify(origin),
          )
        : AsyncStorage.removeItem(CONNECTION_ORIGIN_STORAGE_KEY);
      void write.catch(() => undefined);
    },
    [],
  );

  useEffect(() => {
    const revision = connectionOriginRevision.current;
    let active = true;
    void AsyncStorage.getItem(CONNECTION_ORIGIN_STORAGE_KEY)
      .then((saved) => {
        if (!active || revision !== connectionOriginRevision.current) return;
        const origin = parseConnectionOrigin(saved);
        connectionOriginRef.current = origin;
        setConnectionOriginState(origin);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) connectionOriginLoaded.current = true;
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(SMART_PAUSE_STORAGE_KEY)
      .then(async (saved) => {
        let parsed: { resumeAt?: number; profileId?: string } | null = null;
        try {
          parsed = saved ? JSON.parse(saved) : null;
        } catch {
          parsed = null;
        }
        if (Platform.OS === "android") {
          const native = await BaryoVpnNative.getSmartPauseAsync().catch(
            () => ({ active: false, resumeAt: 0 }),
          );
          if (native.active && parsed?.profileId)
            parsed.resumeAt = native.resumeAt;
          else if (!native.active) parsed = null;
        }
        if (!active) return;
        if (parsed?.profileId && Number(parsed.resumeAt) > Date.now()) {
          const value = {
            resumeAt: Number(parsed.resumeAt),
            profileId: parsed.profileId,
          };
          setSmartPause(value);
          await AsyncStorage.setItem(
            SMART_PAUSE_STORAGE_KEY,
            JSON.stringify(value),
          );
        } else {
          setSmartPause(null);
          await AsyncStorage.removeItem(SMART_PAUSE_STORAGE_KEY);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!smartPause) return;
    const timer = setInterval(() => {
      if (Date.now() >= smartPause.resumeAt) {
        setSmartPause(null);
        void AsyncStorage.removeItem(SMART_PAUSE_STORAGE_KEY);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [smartPause]);

  const subscriptionsRef = useRef<SubscriptionSource[]>([]);
  useEffect(() => {
    profilesRef.current = profiles;
    selectedIdRef.current = selectedId;
  }, [profiles, selectedId]);
  useEffect(() => {
    subscriptionsRef.current = subscriptions;
  }, [subscriptions]);

  const configureScheduledRefresh = useCallback(
    async (nextSettings: VpnSettings, sourceList: SubscriptionSource[]) => {
      if (Platform.OS !== "android") return;
      const sources = await Promise.all(
        sourceList.map(async (source) => ({
          id: source.id,
          url: await getSubscriptionUrl(source.id),
        })),
      );
      const valid = sources.filter(
        (source): source is { id: string; url: string } => Boolean(source.url),
      );
      await BaryoVpnNative.configureSubscriptionRefreshAsync(
        Boolean(nextSettings.subscriptionRefreshEnabled),
        nextSettings.subscriptionRefreshIntervalMinutes ?? 60,
        nextSettings.subscriptionRefreshWifiOnly === true,
        JSON.stringify(valid),
      );
    },
    [],
  );

  const refreshNative = useCallback(() => {
    if (Platform.OS !== "android") return;
    try {
      const nextStatus = BaryoVpnNative.getStatus();
      const metric = (value: unknown, maximum: number) => {
        const number = typeof value === "number" ? value : Number(value);
        return Number.isFinite(number) && number >= 0 && number <= maximum
          ? number
          : 0;
      };
      const normalizedStatus: ConnectionStatus = {
        ...nextStatus,
        stopPending:
          nextStatus.stopPending ?? nextStatus.state === "disconnecting",
        downloadBytes: metric(
          nextStatus.downloadBytes,
          Number.MAX_SAFE_INTEGER,
        ),
        uploadBytes: metric(nextStatus.uploadBytes, Number.MAX_SAFE_INTEGER),
        downloadRate: metric(nextStatus.downloadRate, 1024 ** 5),
        uploadRate: metric(nextStatus.uploadRate, 1024 ** 5),
        totalDownloadBytes: metric(
          nextStatus.totalDownloadBytes,
          Number.MAX_SAFE_INTEGER,
        ),
        totalUploadBytes: metric(
          nextStatus.totalUploadBytes,
          Number.MAX_SAFE_INTEGER,
        ),
        trafficAvailable: nextStatus.trafficAvailable ?? false,
        trafficRateReady: nextStatus.trafficRateReady ?? false,
        trafficSource: nextStatus.trafficSource ?? "unavailable",
      };
      const currentStatus = statusRef.current;
      if (
        stopRequested.current &&
        !normalizedStatus.stopPending &&
        Date.now() < stopGraceUntil.current &&
        (normalizedStatus.state === "connected" ||
          normalizedStatus.state === "connecting")
      ) {
        return;
      }
      if (
        normalizedStatus.state === "disconnected" &&
        !normalizedStatus.stopPending
      ) {
        stopGraceUntil.current = 0;
      }
      if (
        normalizedStatus.state === "disconnected" &&
        currentStatus.state === "connecting" &&
        Date.now() < connectionStartGraceUntil.current
      ) {
        return;
      }
      if (
        connectionOriginLoaded.current &&
        (normalizedStatus.state === "disconnected" ||
          normalizedStatus.state === "error") &&
        connectionOriginRef.current
      ) {
        updateConnectionOrigin(null);
      }
      statusRef.current = normalizedStatus;
      setStatus((current) => {
        return current.state === normalizedStatus.state &&
          current.profileName === normalizedStatus.profileName &&
          current.error === normalizedStatus.error &&
          current.startedAt === normalizedStatus.startedAt &&
          current.downloadBytes === normalizedStatus.downloadBytes &&
          current.uploadBytes === normalizedStatus.uploadBytes &&
          current.downloadRate === normalizedStatus.downloadRate &&
          current.uploadRate === normalizedStatus.uploadRate &&
          current.totalDownloadBytes === normalizedStatus.totalDownloadBytes &&
          current.totalUploadBytes === normalizedStatus.totalUploadBytes &&
          current.trafficSessionId === normalizedStatus.trafficSessionId &&
          current.trafficSampledAt === normalizedStatus.trafficSampledAt &&
          current.trafficAvailable === normalizedStatus.trafficAvailable &&
          current.trafficRateReady === normalizedStatus.trafficRateReady &&
          current.trafficSource === normalizedStatus.trafficSource &&
          current.stopPending === normalizedStatus.stopPending &&
          current.logRevision === normalizedStatus.logRevision
          ? current
          : normalizedStatus;
      });
      if (lastLogRevision.current !== normalizedStatus.logRevision) {
        // Log retrieval is deliberately isolated from live status. A transient
        // diagnostics read failure must not turn a healthy tunnel into an error.
        // Commit the revision only after a successful read so the next poll
        // retries instead of leaving the viewer empty indefinitely.
        try {
          const nextLogs = BaryoVpnNative.getLogs();
          if (!Array.isArray(nextLogs)) throw new Error("Invalid log response");
          lastLogRevision.current = normalizedStatus.logRevision;
          setLogsLoaded(true);
          setLogs((current) =>
            current.length === nextLogs.length &&
            current.at(-1)?.id === nextLogs.at(-1)?.id
              ? current
              : nextLogs,
          );
        } catch {
          // The unchanged revision causes the next poll to retry this read.
        }
      }
    } catch {
      setLogsLoaded(true);
      setStatus((current) => {
        const fallback: ConnectionStatus = {
          ...EMPTY_STATUS,
          state: "error",
          error:
            "Native VPN runtime is unavailable. Reinstall the current release APK.",
        };
        const shouldPreserve =
          current.state === "connected" || current.state === "disconnecting";
        statusRef.current = shouldPreserve ? current : fallback;
        return shouldPreserve ? current : fallback;
      });
    }
  }, [updateConnectionOrigin]);

  const refreshProfiles = useCallback(async () => {
    const [next, nextSubscriptions, storedId] = await Promise.all([
      loadProfiles(),
      loadSubscriptions(),
      loadSelectedProfileId(),
    ]);
    const resolvedId = resolveSelectedProfileId(next, storedId);
    setProfiles(next);
    setSubscriptions(nextSubscriptions);
    setSelectedId(resolvedId);
    if (storedId !== resolvedId) await persistSelectedProfileId(resolvedId);
  }, []);

  const retryStartup = useCallback(() => {
    setStartupError(false);
    setLoaded(false);
    setStartupRetryToken((current) => current + 1);
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [, nextSettings] = await Promise.all([
          refreshProfiles(),
          loadSettings(),
        ]);
        if (!active) return;
        setStartupError(false);
        setSettings(nextSettings);
        setColorScheme(
          nextSettings.theme === "system" ? systemScheme : nextSettings.theme,
        );
        setAccentTheme(nextSettings.accentTheme ?? "purple");
      } catch {
        if (active) setStartupError(true);
      } finally {
        if (active) setLoaded(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [
    refreshProfiles,
    setAccentTheme,
    setColorScheme,
    startupRetryToken,
    systemScheme,
  ]);

  useEffect(() => {
    if (!loaded || Platform.OS !== "android") return;
    let active = true;
    const task = InteractionManager.runAfterInteractions(() => {
      void (async () => {
        for (const source of subscriptions) {
          if (!active) return;
          const scheduled =
            await BaryoVpnNative.getScheduledSubscriptionRefreshAsync(
              source.id,
            );
          if (!scheduled) continue;
          try {
            const cached = JSON.parse(scheduled) as { payload?: string };
            if (!cached.payload) continue;
            const result = parseSubscriptionPayload(cached.payload);
            const next = await replaceSubscriptionProfiles(
              source.id,
              result.profiles,
              result.format,
              result,
            );
            setProfiles(next.profiles);
            setSubscriptions(next.subscriptions);
            const previousSelected = profilesRef.current.find(
              (profile) => profile.id === selectedIdRef.current,
            );
            const nextSelectedId = resolveSubscriptionRefreshSelection(
              next.profiles,
              previousSelected,
              source.id,
            );
            setSelectedId(nextSelectedId);
            await persistSelectedProfileId(nextSelectedId);
          } catch (error) {
            await recordSubscriptionFailure(
              source.id,
              formatError(error, "SUBSCRIPTION"),
            );
          } finally {
            await BaryoVpnNative.acknowledgeScheduledSubscriptionRefreshAsync(
              source.id,
            );
          }
        }
      })();
    });
    return () => {
      active = false;
      task.cancel();
    };
  }, [loaded, subscriptions]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;
    const updatePolling = (state: string) => {
      if (timer) clearTimeout(timer);
      timer = null;
      if (state !== "active") return;
      const poll = () => {
        if (cancelled || AppState.currentState !== "active") return;
        refreshNative();
        // Native sampling is battery-aware; keep the bridge read faster than
        // the freshness window so LIVE/MEASURING changes are visible promptly.
        const live =
          statusRef.current.state === "connected" ||
          statusRef.current.state === "connecting" ||
          statusRef.current.state === "disconnecting";
        const interval = live ? 1000 : 2500;
        timer = setTimeout(poll, interval);
      };
      poll();
    };
    updatePolling(AppState.currentState);
    const subscription = AppState.addEventListener("change", updatePolling);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      subscription.remove();
    };
  }, [refreshNative]);

  useEffect(() => {
    if (!loaded || Platform.OS !== "android") return;
    let active = true;
    const enforce = async (forceFlush = false) => {
      if (protectedUsageEnforcementInFlight.current) {
        protectedUsageRefreshPending.current = true;
        return;
      }
      protectedUsageEnforcementInFlight.current = true;
      try {
        const profile = profilesRef.current.find(
          (item) => item.id === selectedIdRef.current,
        );
        if (!profile?.protectedPolicy?.locked) {
          protectedTrafficRef.current = null;
          return;
        }
        const reason = protectedProfileBlockReason(profile);
        const currentStatus = statusRef.current;
        if (reason && currentStatus.state === "connected") {
          await BaryoVpnNative.stopVpnAsync().catch(() => undefined);
          if (active)
            setStatus({
              ...EMPTY_STATUS,
              state: "error",
              error:
                reason === "expired"
                  ? "Protected share expired."
                  : "Protected share data quota reached.",
            });
          return;
        }
        if (
          currentStatus.state !== "connected" ||
          !currentStatus.trafficAvailable
        )
          return;
        const current = protectedTrafficRef.current;
        const sessionId =
          currentStatus.trafficSessionId || `legacy-${currentStatus.startedAt}`;
        const total =
          Math.max(0, currentStatus.downloadBytes) +
          Math.max(0, currentStatus.uploadBytes);
        const delta =
          !current ||
          current.profileId !== profile.id ||
          current.sessionId !== sessionId ||
          total < current.bytes
            ? 0
            : total - current.bytes;
        const pendingBytes =
          current &&
          current.profileId === profile.id &&
          current.sessionId === sessionId &&
          total >= current.bytes
            ? current.pendingBytes + delta
            : 0;
        const now = Date.now();
        protectedTrafficRef.current = {
          profileId: profile.id,
          sessionId,
          bytes: total,
          pendingBytes,
          lastFlushedAt:
            current &&
            current.profileId === profile.id &&
            current.sessionId === sessionId
              ? current.lastFlushedAt
              : now,
        };
        if (pendingBytes <= 0) return;
        const quota = profile.protectedPolicy.quotaBytes;
        const projected =
          Math.max(0, profile.protectedPolicy.consumedBytes ?? 0) +
          pendingBytes;
        const shouldFlush =
          forceFlush ||
          pendingBytes >= 256 * 1024 ||
          now - (protectedTrafficRef.current.lastFlushedAt ?? now) >= 15_000 ||
          (quota !== undefined && projected >= quota);
        if (!shouldFlush) return;
        protectedTrafficRef.current.pendingBytes = 0;
        protectedTrafficRef.current.lastFlushedAt = now;
        const next = await flushProtectedUsageSafely(
          () => recordProtectedUsage(profile.id, pendingBytes),
          () => {
            restoreProtectedUsagePending(
              protectedTrafficRef.current,
              profile.id,
              sessionId,
              pendingBytes,
            );
          },
        );
        if (!next) return;
        if (!active) return;
        setProfiles(next);
        const updated = next.find((item) => item.id === profile.id);
        if (updated && protectedProfileBlockReason(updated)) {
          await BaryoVpnNative.stopVpnAsync().catch(() => undefined);
          setStatus({
            ...EMPTY_STATUS,
            state: "error",
            error: "Protected share data quota reached.",
          });
        }
      } finally {
        protectedUsageEnforcementInFlight.current = false;
        if (active && protectedUsageRefreshPending.current) {
          protectedUsageRefreshPending.current = false;
          runEnforcement();
        }
      }
    };
    const runEnforcement = (forceFlush = false) => {
      // Timer and AppState callbacks must never create an unhandled rejection.
      void enforce(forceFlush).catch(() => undefined);
    };
    runEnforcement();
    // Quota enforcement is a safety boundary, not a live UI ticker. A longer
    // cadence avoids keeping the JS runtime awake while preserving immediate
    // flushes on backgrounding and on pending protected-usage changes.
    const enforcementInterval =
      (settings.batterySaverMode ?? true) ? 10000 : 3000;
    const timer = setInterval(() => runEnforcement(), enforcementInterval);
    const appStateSubscription = AppState.addEventListener(
      "change",
      (state) => {
        if (state !== "active") runEnforcement(true);
      },
    );
    return () => {
      active = false;
      protectedUsageRefreshPending.current = false;
      clearInterval(timer);
      appStateSubscription.remove();
    };
  }, [loaded, settings.batterySaverMode]);

  const profileIndex = useMemo(() => indexProfiles(profiles), [profiles]);
  const selectedProfile = useMemo(
    () => (selectedId ? (profileIndex.byId.get(selectedId) ?? null) : null),
    [profileIndex, selectedId],
  );

  useEffect(() => {
    if (Platform.OS !== "android" || !loaded || !settings.vpnScheduleEnabled) {
      if (!settings.vpnScheduleEnabled) scheduleProfileSyncKey.current = null;
      return;
    }
    if (!selectedProfile) return;
    const syncKey = [
      selectedProfile.id,
      selectedProfile.updatedAt,
      selectedProfile.configFingerprint ?? "",
      settings.vpnScheduleOnMinutes ?? 480,
      settings.vpnScheduleOffMinutes ?? 1380,
    ].join(":");
    if (scheduleProfileSyncKey.current === syncKey) return;
    let active = true;
    void (async () => {
      const outbound = await getSecureOutbound(selectedProfile.id);
      if (!outbound) return;
      const config = buildXrayConfig(selectedProfile, outbound, settings);
      await BaryoVpnNative.configureVpnScheduleAsync(
        true,
        settings.vpnScheduleOnMinutes ?? 480,
        settings.vpnScheduleOffMinutes ?? 1380,
        config,
        nativeOptions(selectedProfile, settings),
      );
      if (active) scheduleProfileSyncKey.current = syncKey;
    })().catch(() => {
      // A transient secure-store read is retried on the next profile/settings change.
    });
    return () => {
      active = false;
    };
  }, [loaded, selectedProfile, settings]);
  const selectProfile = useCallback(
    async (id: string, options?: { suppressAutoStart?: boolean }) => {
      // Apply the selection immediately. Secure profile payloads are loaded only
      // when connecting, so waiting for AsyncStorage here made a large server
      // list feel frozen after every tap.
      // Update the ref in the same tick: a Subscription refresh that starts right
      // after a tap must see this choice, not the previous render's value.
      selectedIdRef.current = id;
      setSelectedId(id);
      explicitSelectionForAutoStart.current = options?.suppressAutoStart
        ? null
        : id;
      void persistSelectedProfileId(id).catch(() => {
        // The in-memory selection remains valid for this session even if the
        // persistence layer is temporarily busy or unavailable.
      });
    },
    [],
  );

  const markSeen = useCallback(async (id: string) => {
    setProfiles(await markProfileSeen(id));
  }, []);

  const importProfiles = useCallback(
    async (imports: ImportedProfile[]) => {
      const currentProfiles = profilesRef.current;
      const beforeIds = new Set(currentProfiles.map((profile) => profile.id));
      const nextProfiles = await saveImportedProfiles(imports, {
        makeDefault: currentProfiles.length === 0,
      });
      const addedProfile = nextProfiles.find(
        (profile) => !beforeIds.has(profile.id),
      );
      setProfiles(nextProfiles);
      if (addedProfile) {
        setSelectedId(addedProfile.id);
        await persistSelectedProfileId(addedProfile.id);
      } else {
        await refreshProfiles();
      }
    },
    [refreshProfiles],
  );

  const exportBackup = useCallback(
    async (
      password?: string,
      ids?: string[],
      networkPolicy?: import("./types").NetworkPolicy,
      protectedPolicy?: ProtectedSharePolicy,
    ) => {
      const chosen = profiles.filter(
        (profile) => !ids || ids.includes(profile.id),
      );
      if (!chosen.length)
        throw new Error("Select at least one standard Xray profile to export.");
      if (
        chosen.some(
          (profile) =>
            profile.protectedPolicy?.locked &&
            !profile.protectedPolicy.allowReexport,
        )
      )
        throw new Error(
          "A protected profile in this selection does not allow re-export.",
        );
      if (protectedPolicy && !password?.trim())
        throw new Error(
          "Protected share requires a password of at least 8 characters.",
        );
      if (protectedPolicy && (password?.trim().length ?? 0) < 8)
        throw new Error(
          "Protected share password must be at least 8 characters.",
        );
      if (
        protectedPolicy &&
        protectedPolicy.expiresAt &&
        protectedPolicy.expiresAt <= Date.now()
      )
        throw new Error("Protected share expiry must be in the future.");
      const policy = protectedPolicy
        ? {
            ...protectedPolicy,
            networkPolicy: networkPolicy ?? protectedPolicy.networkPolicy,
          }
        : undefined;
      const backup: BaryoBackup = {
        format: "baryo-backup",
        version: policy ? 3 : 2,
        exportedAt: Date.now(),
        protectedShare: policy,
        subscriptions: await Promise.all(
          subscriptions.map(async (metadata) => ({
            metadata,
            url: (await getSubscriptionUrl(metadata.id)) || "",
          })),
        ),
        settings,
        profiles: await Promise.all(
          chosen.map(async (metadata) => {
            const outbound = await getSecureOutbound(metadata.id);
            if (!outbound)
              throw new Error(
                `Secure data for ${metadata.name} is unavailable.`,
              );
            return {
              metadata: {
                ...metadata,
                ...(networkPolicy ? { networkPolicy } : {}),
                ...(policy ? { protectedPolicy: policy } : {}),
              },
              outbound,
            };
          }),
        ),
      };
      return serializeBackup(backup, password);
    },
    [profiles, settings, subscriptions],
  );

  const importBackup = useCallback(
    async (encoded: string, password: string) => {
      const backup = await decryptBackup(encoded, password);
      let added = 0;
      const sourceMap = new Map<string, string>();
      for (const source of backup.subscriptions ?? []) {
        const restored = await createSubscription(
          source.metadata.name,
          source.url,
        );
        sourceMap.set(source.metadata.id, restored.id);
      }
      for (const item of backup.profiles) {
        await saveImportedProfile(
          {
            name: item.metadata.name,
            protocol: item.metadata.protocol as ImportedProfile["protocol"],
            host: item.metadata.host,
            port: item.metadata.port,
            networkPolicy: item.metadata.networkPolicy,
            protectedPolicy:
              item.metadata.protectedPolicy ?? backup.protectedShare,
            outbound: item.outbound,
          },
          {
            makeDefault: profiles.length === 0 && added === 0,
            sourceId: item.metadata.sourceId
              ? sourceMap.get(item.metadata.sourceId)
              : undefined,
          },
        );
        added += 1;
      }
      for (const [oldId, newId] of sourceMap)
        await setSubscriptionProfileCount(
          newId,
          backup.profiles.filter((item) => item.metadata.sourceId === oldId)
            .length,
        );
      await refreshProfiles();
      const restoredSettings = { ...backup.settings, videoTurboSafe: true };
      await persistSettings(restoredSettings);
      setSettings(restoredSettings);
      setColorScheme(
        restoredSettings.theme === "system"
          ? systemScheme
          : restoredSettings.theme,
      );
      setAccentTheme(restoredSettings.accentTheme ?? "purple");
      return added;
    },
    [
      profiles.length,
      refreshProfiles,
      setAccentTheme,
      setColorScheme,
      systemScheme,
    ],
  );

  const exportConfigTransfer = useCallback(
    async (password?: string) => {
      if (password?.trim() && password.trim().length < 8)
        throw new Error(
          "Use at least 8 characters or leave the password empty.",
        );
      const transfer: BaryoVpnTransfer = {
        format: "baryo-vpn-transfer",
        version: 1,
        exportedAt: Date.now(),
        subscriptions: await Promise.all(
          subscriptions.map(async (metadata) => ({
            metadata,
            url: (await getSubscriptionUrl(metadata.id)) || "",
          })),
        ),
        profiles: await Promise.all(
          profiles.map(async (metadata) => {
            const outbound = await getSecureOutbound(metadata.id);
            if (!outbound)
              throw new Error(
                `Secure data for ${metadata.name} is unavailable.`,
              );
            return { metadata, outbound };
          }),
        ),
      };
      return serializeBaryoVpnTransfer(transfer, password);
    },
    [profiles, subscriptions],
  );

  const importConfigTransfer = useCallback(
    async (encoded: string, password?: string) => {
      const transfer = await decryptBaryoVpnTransfer(encoded, password);
      let added = 0;
      const sourceMap = new Map<string, string>();
      for (const source of transfer.subscriptions) {
        if (!source.url.trim()) continue;
        const restored = await createSubscription(
          source.metadata.name,
          source.url,
        );
        sourceMap.set(source.metadata.id, restored.id);
      }
      for (const item of transfer.profiles) {
        await saveImportedProfile(
          {
            name: item.metadata.name,
            description: item.metadata.description,
            protocol: item.metadata.protocol as ImportedProfile["protocol"],
            host: item.metadata.host,
            port: item.metadata.port,
            kind: item.metadata.kind,
            networkPolicy: item.metadata.networkPolicy,
            protectedPolicy: item.metadata.protectedPolicy,
            outbound: item.outbound,
          },
          {
            makeDefault: profiles.length === 0 && added === 0,
            sourceId: item.metadata.sourceId
              ? sourceMap.get(item.metadata.sourceId)
              : undefined,
          },
        );
        added += 1;
      }
      for (const [oldId, newId] of sourceMap)
        await setSubscriptionProfileCount(
          newId,
          transfer.profiles.filter((item) => item.metadata.sourceId === oldId)
            .length,
        );
      await refreshProfiles();
      return added;
    },
    [profiles.length, refreshProfiles],
  );

  const removeProfiles = useCallback(
    async (ids: string[]) => {
      const selected = new Set(ids);
      if (!selected.size) return;
      if (
        status.state === "connected" &&
        selectedId &&
        selected.has(selectedId)
      )
        await BaryoVpnNative.stopVpnAsync();
      const nextProfiles = await deleteProfiles(ids);
      setProfiles(nextProfiles);
      const nextSelectedId =
        selectedId && !selected.has(selectedId)
          ? resolveSelectedProfileId(nextProfiles, selectedId)
          : resolveSelectedProfileId(nextProfiles, null);
      setSelectedId(nextSelectedId);
      await persistSelectedProfileId(nextSelectedId);
      const sourceIds = new Set(
        profiles
          .filter((profile) => selected.has(profile.id))
          .map((profile) => profile.sourceId)
          .filter((sourceId): sourceId is string => Boolean(sourceId)),
      );
      if (sourceIds.size)
        setSubscriptions(
          await Promise.all(
            [...sourceIds].map(async (sourceId) => {
              const updated = await setSubscriptionProfileCount(
                sourceId,
                nextProfiles.filter((profile) => profile.sourceId === sourceId)
                  .length,
              );
              return updated.find((source) => source.id === sourceId);
            }),
          ).then((sources) => {
            const byId = new Map(
              sources
                .filter((source): source is SubscriptionSource =>
                  Boolean(source),
                )
                .map((source) => [source.id, source]),
            );
            return subscriptions.map((source) => byId.get(source.id) ?? source);
          }),
        );
    },
    [profiles, selectedId, status.state, subscriptions],
  );

  const removeProfile = useCallback(
    async (id: string) => {
      await removeProfiles([id]);
    },
    [removeProfiles],
  );

  const rename = useCallback(async (id: string, name: string) => {
    setProfiles(await renameProfile(id, name));
  }, []);
  const duplicateProfile = useCallback(
    async (id: string) => {
      const source = profiles.find((profile) => profile.id === id);
      if (!source) throw new Error("This profile is no longer available.");
      const outbound = await getSecureOutbound(id);
      if (!outbound) throw new Error("Secure profile data is unavailable.");
      const copy = await saveImportedProfile(
        {
          name: `${source.name} Copy`,
          description: source.description,
          protocol: source.protocol,
          host: source.host,
          port: source.port,
          kind: source.kind,
          networkPolicy: source.networkPolicy,
          outbound,
        },
        { makeDefault: false },
      );
      setProfiles(await loadProfiles());
      return copy;
    },
    [profiles],
  );
  const updateEndpoint = useCallback(
    async (id: string, host: string, port: number) => {
      setProfiles(await updateProfileEndpoint(id, host, port));
    },
    [],
  );
  const loadTransport = useCallback(
    async (id: string) => loadProfileTransport(id),
    [],
  );
  const updateTransport = useCallback(
    async (id: string, state: TransportEditorState) => {
      setProfiles(await updateProfileTransport(id, state));
    },
    [],
  );
  const setNetworkPolicy = useCallback(
    async (id: string, policy: import("./types").NetworkPolicy) => {
      setProfiles(await updateProfileNetworkPolicy(id, policy));
    },
    [],
  );
  const setFallbackChain = useCallback(
    async (id: string, fallbackProfileIds: string[]) => {
      setProfiles(await updateProfileFallbackChain(id, fallbackProfileIds));
    },
    [],
  );
  const makeDefault = useCallback(async (id: string) => {
    setProfiles(await setDefaultProfile(id));
  }, []);

  // Refreshes rewrite the shared profile list. Running two at once could make
  // one overwrite the other's result, so they are queued one after another.
  const refreshChain = useRef<Promise<unknown>>(Promise.resolve());

  const refreshSubscription = useCallback(
    (id: string) => {
      if (refreshInFlight.current.has(id))
        return Promise.reject(
          new Error("This subscription is already being updated."),
        );
      refreshInFlight.current.add(id);
      setRefreshingSubscriptionId(id);
      const run = () => refreshSubscriptionNow(id);
      const queued = refreshChain.current.then(run, run);
      refreshChain.current = queued.catch(() => undefined);
      return queued;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const refreshSubscriptionNow = useCallback(async (id: string) => {
    try {
      const url = await getSubscriptionUrl(id);
      if (!url)
        throw new Error(
          "Subscription URL is unavailable. Add the source again.",
        );
      const source = subscriptionsRef.current.find((item) => item.id === id);
      const network =
        Platform.OS === "android"
          ? await BaryoVpnNative.getActiveNetworkTypeAsync()
          : "other";
      if (source?.wifiOnlyRefresh === true && network !== "wifi")
        throw new Error(
          "This subscription is configured to refresh only on Wi‑Fi.",
        );
      const previousSnapshots = await Promise.all(
        profilesRef.current
          .filter((profile) => profile.sourceId === id)
          .map(async (profile) => ({
            profile,
            outbound: await getSecureOutbound(profile.id),
          })),
      );
      await createSubscriptionRestorePoint(id);
      const result = await fetchSubscription(url);
      // Read the selection AFTER the network wait: the user may have chosen
      // another config while the download was running.
      const selectionBefore = selectedIdRef.current;
      const previousSelected = profilesRef.current.find(
        (profile) => profile.id === selectionBefore,
      );
      const next = await replaceSubscriptionProfiles(
        id,
        result.profiles,
        result.format,
        result,
      );
      profilesRef.current = next.profiles;
      setProfiles(next.profiles);
      setSubscriptions(await setSubscriptionQuota(id, result.quota));
      // If the user picked something else during the replace, respect that
      // as long as it still exists; otherwise stay on the same config.
      const userMoved = selectedIdRef.current !== selectionBefore;
      const nextSelectedId =
        userMoved &&
        selectedIdRef.current &&
        next.profiles.some((profile) => profile.id === selectedIdRef.current)
          ? selectedIdRef.current
          : resolveSubscriptionRefreshSelection(
              next.profiles,
              previousSelected,
              id,
            );
      selectedIdRef.current = nextSelectedId;
      setSelectedId(nextSelectedId);
      await persistSelectedProfileId(nextSelectedId);
      const afterSnapshots = await Promise.all(
        next.profiles
          .filter((profile) => profile.sourceId === id)
          .map(async (profile) => ({
            profile,
            outbound: await getSecureOutbound(profile.id),
          })),
      );
      const before = previousSnapshots.filter(
        (
          item,
        ): item is {
          profile: ServerProfile;
          outbound: Record<string, unknown>;
        } => item.outbound !== null,
      );
      const after = afterSnapshots.filter(
        (
          item,
        ): item is {
          profile: ServerProfile;
          outbound: Record<string, unknown>;
        } => item.outbound !== null,
      );
      const persistedCount = next.profiles.filter(
        (profile) => profile.sourceId === id,
      ).length;
      return {
        ...result,
        added: persistedCount,
        diff: {
          ...diffSubscriptionProfiles(before, after),
          retainedMissing: next.profiles.filter(
            (profile) =>
              profile.sourceId === id &&
              profile.refreshStatus === "missing-from-latest",
          ).length,
        },
      };
    } catch (error) {
      const message = formatError(error, "SUBSCRIPTION");
      setSubscriptions(await recordSubscriptionFailure(id, message));
      throw error instanceof Error ? error : new Error(message);
    } finally {
      refreshInFlight.current.delete(id);
      const [stillRefreshing] = refreshInFlight.current;
      setRefreshingSubscriptionId(stillRefreshing ?? null);
    }
  }, []);

  const addSubscription = useCallback(
    async (
      name: string,
      url: string,
    ): Promise<{ id: string; result: SubscriptionParseResult }> => {
      const normalizedUrl = normalizeSubscriptionUrl(url);
      const pending = pendingSubscriptionAdds.current.get(normalizedUrl);
      if (pending) return pending;

      const attempt = (async () => {
        // Never persist a source before its network payload is received and
        // parsed. A timeout, HTTP error, or invalid payload therefore leaves no
        // empty subscription tab or retry-created profile behind.
        const result = await fetchSubscription(normalizedUrl);
        const existingSources = await loadSubscriptions();
        for (const existing of existingSources) {
          if ((await getSubscriptionUrl(existing.id)) === normalizedUrl)
            return { id: existing.id, result };
        }
        let sourceId: string | null = null;
        try {
          const source = await createSubscription(name, normalizedUrl);
          sourceId = source.id;
          const next = await replaceSubscriptionProfiles(
            source.id,
            result.profiles,
            result.format,
            result,
          );
          const nextSubscriptions = await setSubscriptionQuota(
            source.id,
            result.quota,
          );
          const previousSelected = profilesRef.current.find(
            (profile) => profile.id === selectedIdRef.current,
          );
          const nextSelectedId =
            next.profiles.find((profile) => profile.sourceId === source.id)
              ?.id ??
            resolveSubscriptionRefreshSelection(
              next.profiles,
              previousSelected,
              source.id,
            );
          await configureScheduledRefresh(settings, nextSubscriptions);
          setProfiles(next.profiles);
          setSubscriptions(nextSubscriptions);
          setSelectedId(nextSelectedId);
          await persistSelectedProfileId(nextSelectedId);
          return { id: source.id, result };
        } catch (error) {
          if (sourceId) {
            // A storage/scheduling failure after source creation must roll back
            // the source and any associated profile records before the caller
            // offers another attempt.
            try {
              const rolledBack = await deleteSubscription(sourceId);
              setProfiles(rolledBack.profiles);
              setSubscriptions(rolledBack.subscriptions);
              const restoredSelectedId = resolveSelectedProfileId(
                rolledBack.profiles,
                selectedIdRef.current,
              );
              setSelectedId(restoredSelectedId);
              await persistSelectedProfileId(restoredSelectedId);
            } catch {
              // Preserve the original error; a later app launch can reconcile
              // storage if the device's secure store is temporarily unavailable.
            }
          }
          throw error;
        }
      })();

      pendingSubscriptionAdds.current.set(normalizedUrl, attempt);
      try {
        return await attempt;
      } finally {
        pendingSubscriptionAdds.current.delete(normalizedUrl);
      }
    },
    [configureScheduledRefresh, settings],
  );

  const removeSubscription = useCallback(
    async (id: string) => {
      const selected = profiles.find((profile) => profile.id === selectedId);
      if (selected?.sourceId === id && status.state === "connected")
        await BaryoVpnNative.stopVpnAsync();
      const next = await deleteSubscription(id);
      setProfiles(next.profiles);
      setSubscriptions(next.subscriptions);
      const nextSelectedId = resolveSelectedProfileId(
        next.profiles,
        selectedId,
      );
      setSelectedId(nextSelectedId);
      await persistSelectedProfileId(nextSelectedId);
      await configureScheduledRefresh(settings, next.subscriptions);
    },
    [configureScheduledRefresh, profiles, selectedId, settings, status.state],
  );

  const restoreSubscription = useCallback(
    async (id: string) => {
      const next = await restoreSubscriptionRestorePoint(id);
      setProfiles(next);
      const selected = resolveSelectedProfileId(next, selectedId);
      setSelectedId(selected);
      await persistSelectedProfileId(selected);
    },
    [selectedId],
  );
  const updateSubscriptionPolicyAction = useCallback(
    async (
      id: string,
      patch: Pick<
        SubscriptionSource,
        "wifiOnlyRefresh" | "allowFallback" | "includeInRecommendations"
      >,
    ) => {
      const nextSubscriptions = await updateSubscriptionPolicy(id, patch);
      setSubscriptions(nextSubscriptions);
      if (patch.wifiOnlyRefresh !== undefined)
        await configureScheduledRefresh(settings, nextSubscriptions);
    },
    [configureScheduledRefresh, settings],
  );

  const renameSubscriptionSource = useCallback(
    async (id: string, name: string) => {
      setSubscriptions(await renameSubscription(id, name));
    },
    [],
  );
  const updateSubscriptionSource = useCallback(
    async (id: string, name: string, url: string) => {
      const normalizedUrl = normalizeSubscriptionUrl(url);
      const nextSubscriptions = await updateSubscription(
        id,
        name,
        normalizedUrl,
      );
      setSubscriptions(nextSubscriptions);
      await configureScheduledRefresh(settings, nextSubscriptions);
    },
    [configureScheduledRefresh, settings],
  );

  const cancelPing = useCallback(() => {
    if (Platform.OS === "android") BaryoVpnNative.cancelPing();
  }, []);

  const test = useCallback(
    async (profile: ServerProfile) => {
      if (Platform.OS !== "android")
        throw new Error("Server tests run on an Android development build.");
      // Use the latest lifecycle snapshot, not the render-time closure. Native
      // teardown can begin between two bridge polls; the old code then routed
      // that stale snapshot into pingActiveAsync and surfaced an exception.
      const route = resolvePingRoute(
        statusRef.current.state,
        selectedIdRef.current,
        profile.id,
      );
      if (route === "blocked") {
        if (
          statusRef.current.state === "connected" &&
          selectedIdRef.current !== profile.id
        )
          throw new Error(
            "This profile cannot be probed while another profile owns the active VPN session. The native Xray runtime is single-instance, so the active tunnel was preserved instead of being interrupted.",
          );
        throw new Error(
          "The VPN is changing state. Wait for it to finish, then test the server again.",
        );
      }
      const isActiveSession = route === "active";
      const activeSessionGeneration = connectionGeneration.current;
      const activeTrafficSessionId = statusRef.current.trafficSessionId;
      let config: string | undefined;
      if (!isActiveSession) {
        const storedOutbound = await getSecureOutbound(profile.id);
        if (!storedOutbound)
          throw new Error(
            "Secure profile data is unavailable. Import the server again.",
          );
        let outbound = storedOutbound;
        let runtimeProfile = profile;
        const outlineSource = outlineSourceFromOutbound(storedOutbound);
        if (outlineSource) {
          const [fresh] = await fetchOutlineAccessKey(outlineSource);
          if (!fresh) throw new Error("Outline key did not contain a server.");
          outbound = fresh.outbound;
          runtimeProfile = { ...profile, host: fresh.host, port: fresh.port };
        }
        config = buildXrayConfig(runtimeProfile, outbound, {
          ...settings,
          mode: "proxy",
        });
        let validation: { success: boolean; error?: string };
        try {
          validation = JSON.parse(
            await BaryoVpnNative.validateConfigAsync(config),
          ) as typeof validation;
        } catch {
          throw new Error("Xray returned an invalid validation response.");
        }
        if (!validation.success)
          throw new Error(
            validation.error || "Xray rejected this configuration.",
          );
      }
      // Health is based on the user-configured HTTP endpoint and expected status.
      // It is independent from the native startup probe, which could block the UI.
      const raw = isActiveSession
        ? await BaryoVpnNative.pingActiveAsync(
            settings.pingUrl,
            settings.pingExpectedStatus,
            4,
            settings.mode,
          )
        : await BaryoVpnNative.pingProfileAsync(
            config as string,
            settings.pingUrl,
            settings.pingExpectedStatus,
            4,
          );
      if (
        isActiveSession &&
        (statusRef.current.state !== "connected" ||
          connectionGeneration.current !== activeSessionGeneration ||
          statusRef.current.trafficSessionId !== activeTrafficSessionId)
      )
        return undefined;
      let probe: {
        success?: boolean;
        data?: { delay?: number; status?: number };
        error?: string;
      };
      try {
        probe = JSON.parse(raw) as typeof probe;
      } catch {
        throw new Error("The native ping returned an invalid response.");
      }
      if (!probe.success && probe.error) throw new Error(probe.error);
      const ping =
        probe.success && typeof probe.data?.delay === "number"
          ? probe.data.delay
          : undefined;
      const statusCode =
        typeof probe.data?.status === "number" ? probe.data.status : undefined;
      setProfiles(
        await updateProfileTest(profile.id, ping, {
          status: statusCode,
          error: probe.error,
        }),
      );
      return ping;
    },
    [settings],
  );

  // Adaptive latency is deliberately connection-start-only. It never owns a
  // timer, reacts to foreground/profile changes, or creates idle battery and
  // network work. Each newly established VPN session is probed at most once.
  const autoPingInFlight = useRef(false);
  const lastAutoPingKey = useRef("");
  const previousConnectionState = useRef(status.state);

  const runAutoPing = useCallback(async () => {
    if (
      !settings.autoPingEnabled ||
      !selectedProfile ||
      status.state !== "connected" ||
      autoPingInFlight.current
    ) {
      return;
    }
    const key = `${selectedProfile.id}:${status.trafficSessionId}`;
    if (lastAutoPingKey.current === key) return;
    lastAutoPingKey.current = key;
    autoPingInFlight.current = true;
    try {
      await test(selectedProfile);
    } catch {
      // Automatic health hints must never surface a disruptive error dialog.
      // The profile keeps the native probe error for the dashboard/details view.
    } finally {
      autoPingInFlight.current = false;
    }
  }, [
    selectedProfile,
    settings.autoPingEnabled,
    status.state,
    status.trafficSessionId,
    test,
  ]);

  useEffect(() => {
    const wasConnected = previousConnectionState.current === "connected";
    previousConnectionState.current = status.state;

    if (status.state !== "connected") return;
    if (!wasConnected) void runAutoPing();
  }, [runAutoPing, status.state]);

  const startConnection = useCallback(
    async (
      modeOverride?: VpnSettings["mode"],
      connectOptions?: {
        profileId?: string;
        settingsOverride?: Partial<VpnSettings>;
        origin?: ConnectionOrigin;
      },
    ) => {
      if (connectInFlight.current) return connectInFlight.current;
      const startingProfile = connectOptions?.profileId
        ? (profiles.find(
            (profile) => profile.id === connectOptions.profileId,
          ) ?? null)
        : selectedProfile;
      const startingSettings = connectOptions?.settingsOverride
        ? { ...settings, ...connectOptions.settingsOverride }
        : settings;
      updateConnectionOrigin(connectOptions?.origin ?? null);
      const operation = (async () => {
        const generation = connectionGeneration.current + 1;
        connectionGeneration.current = generation;
        stopRequested.current = false;
        if (!startingProfile)
          throw new Error("Choose a server before connecting.");
        if (Platform.OS !== "android")
          throw new Error(
            "Baryo VPN must be opened in an Android development build.",
          );
        // Give immediate visual feedback before cleanup checks, network
        // checks, secure-store reads, permission UI, fallback construction and
        // Xray validation. The required work continues in the background, but
        // selecting a profile must never feel like the UI is frozen.
        const immediateConnecting: ConnectionStatus = {
          ...EMPTY_STATUS,
          state: "connecting",
          profileName: startingProfile.name,
          startedAt: Date.now(),
        };
        stopGraceUntil.current = 0;
        statusRef.current = immediateConnecting;
        setStatus(immediateConnecting);
        connectionStartGraceUntil.current = Date.now() + 10000;
        const pendingStop = disconnectInFlight.current;
        if (pendingStop) await pendingStop;
        const currentNativeStatus = BaryoVpnNative.getStatus();
        if (
          currentNativeStatus.stopPending ||
          currentNativeStatus.state === "disconnecting"
        )
          await waitForNativeStopCompletion();
        if (
          stopRequested.current ||
          connectionGeneration.current !== generation
        )
          return;
        // The network snapshot already contains the active/underlying
        // transport. Avoid a second bridge call on every Start.
        const networkState = await withReliabilityTimeout(
          BaryoVpnNative.getNetworkStateAsync(),
          4000,
          "network state",
        );
        const network =
          networkState.underlyingTransport === "wifi" ||
          networkState.underlyingTransport === "mobile"
            ? networkState.underlyingTransport
            : networkState.transport === "wifi" ||
                networkState.transport === "mobile"
              ? networkState.transport
              : "other";
        if (!networkState.connected)
          throw new Error(
            "No network is available. Connect to Wi‑Fi or mobile data, then try again.",
          );
        const isDnaConnection = connectOptions?.origin?.kind === "dna";
        const resolution = isDnaConnection
          ? { profileId: null, settings: startingSettings }
          : resolveNetworkProfile(startingSettings, network);
        const activeSettings = modeOverride
          ? { ...resolution.settings, mode: modeOverride }
          : resolution.settings;
        const connectionProfile = isDnaConnection
          ? startingProfile
          : resolution.profileId
            ? (profiles.find(
                (profile) => profile.id === resolution.profileId,
              ) ?? startingProfile)
            : startingProfile;
        const storedOutbound = await withReliabilityTimeout(
          getSecureOutbound(connectionProfile.id),
          4000,
          "secure profile",
        );
        const protectedReason = protectedProfileBlockReason(connectionProfile);
        if (protectedReason)
          throw new Error(
            protectedReason === "expired"
              ? "This protected share has expired."
              : "This protected share has reached its data quota.",
          );
        const policy = connectionProfile.networkPolicy ?? "all";
        if (policy !== "all" && policy !== "manual") {
          if (
            (policy === "wifi-only" && network !== "wifi") ||
            (policy === "mobile-only" && network !== "mobile")
          )
            throw new Error(
              `This profile is restricted to ${policy === "wifi-only" ? "Wi‑Fi" : "mobile data"}; current network is ${network}.`,
            );
        }
        if (policy === "manual")
          throw new Error(
            "This profile is set to Manual/offline. Change its Network rule before connecting.",
          );
        if (activeSettings.mode === "vpn") {
          const permission = await BaryoVpnNative.requestPermissionAsync();
          if (!permission.granted)
            throw new Error("Android VPN permission was not granted.");
        }
        if (!storedOutbound)
          throw new Error(
            "Secure profile data is unavailable. Import the server again.",
          );
        const gatewayAuth = activeSettings.hotspotGatewayAuthEnabled
          ? {
              username: activeSettings.hotspotGatewayUsername?.trim() ?? "",
              password: (await getHotspotGatewayPassword()) ?? "",
            }
          : null;
        if (
          activeSettings.hotspotGatewayAuthEnabled &&
          (!gatewayAuth?.username || !gatewayAuth.password)
        )
          throw new Error(
            "Hotspot Gateway authentication is enabled but its credentials are missing. Turn authentication off or save them again.",
          );
        let outbound = storedOutbound;
        let runtimeProfile = connectionProfile;
        const outlineSource = outlineSourceFromOutbound(storedOutbound);
        if (outlineSource) {
          const [fresh] = await withReliabilityTimeout(
            fetchOutlineAccessKey(outlineSource),
            18_000,
            "Outline dynamic key refresh",
          );
          if (!fresh) throw new Error("Outline key did not contain a server.");
          outbound = fresh.outbound;
          runtimeProfile = {
            ...connectionProfile,
            host: fresh.host,
            port: fresh.port,
          };
        }
        const runtimeConfig = buildXrayConfig(
          runtimeProfile,
          outbound,
          activeSettings,
          gatewayAuth,
        );
        const options = nativeOptions(runtimeProfile, activeSettings);
        const fallbackOrder = connectionProfile.fallbackProfileIds ?? [];
        const fallbackCandidates = fallbackOrder
          .map((id) => profiles.find((profile) => profile.id === id))
          .filter((profile): profile is ServerProfile => profile !== undefined)
          .filter(
            (profile) =>
              (profile.networkPolicy ?? "all") !== "manual" &&
              (!profile.sourceId ||
                subscriptions.find((source) => source.id === profile.sourceId)
                  ?.allowFallback !== false) &&
              ((profile.networkPolicy ?? "all") === "all" ||
                (profile.networkPolicy === "wifi-only") ===
                  (network === "wifi") ||
                (profile.networkPolicy === "mobile-only") ===
                  (network === "mobile")),
          );
        const fallbackChain = await Promise.all(
          fallbackCandidates.map(async (profile) => {
            let candidateOutbound = await getSecureOutbound(profile.id);
            if (!candidateOutbound) return null;
            let candidateProfile = profile;
            const candidateSource =
              outlineSourceFromOutbound(candidateOutbound);
            if (candidateSource) {
              try {
                const [fresh] = await withReliabilityTimeout(
                  fetchOutlineAccessKey(candidateSource),
                  18_000,
                  "Outline dynamic key refresh",
                );
                if (!fresh) return null;
                candidateOutbound = fresh.outbound;
                candidateProfile = {
                  ...profile,
                  host: fresh.host,
                  port: fresh.port,
                };
              } catch {
                return null;
              }
            }
            const candidateConfig = buildXrayConfig(
              candidateProfile,
              candidateOutbound,
              activeSettings,
              gatewayAuth,
            );
            return {
              config: candidateConfig,
              options: nativeOptions(candidateProfile, activeSettings),
            };
          }),
        );
        const fallbackPayload = JSON.stringify(
          fallbackChain.filter(
            (candidate): candidate is { config: string; options: string } =>
              candidate !== null,
          ),
        );
        // Validate the outbound in a local SOCKS configuration; Android creates the real TUN FD only inside VpnService.
        const validationConfig = buildXrayConfig(
          runtimeProfile,
          outbound,
          { ...activeSettings, mode: "proxy" },
          gatewayAuth,
        );
        if (validatedConfigRef.current !== validationConfig) {
          const validationRaw = await withReliabilityTimeout(
            BaryoVpnNative.validateConfigAsync(validationConfig),
            8000,
            "Xray validation",
          );
          const validation = JSON.parse(validationRaw) as {
            success: boolean;
            error?: string;
          };
          if (!validation.success)
            throw new Error(
              validation.error || "Xray rejected this configuration.",
            );
          validatedConfigRef.current = validationConfig;
        }
        if (
          stopRequested.current ||
          connectionGeneration.current !== generation
        )
          return;
        // Keep the immediate Connecting state above; only the profile name is
        // corrected here when an Outline endpoint was refreshed dynamically.
        if (
          statusRef.current.state === "connecting" &&
          statusRef.current.profileName !== runtimeProfile.name
        ) {
          const correctedConnecting = {
            ...statusRef.current,
            profileName: runtimeProfile.name,
          };
          statusRef.current = correctedConnecting;
          setStatus(correctedConnecting);
        }
        try {
          const startRequest = (async () => {
            await BaryoVpnNative.startVpnAsync(
              runtimeConfig,
              options,
              fallbackPayload,
            );
          })();
          // Keep the native request single-flight while bounding the UI-facing wait.
          await withReliabilityTimeout(startRequest, 12000, "VPN start");
        } catch (error) {
          // A timed-out bridge call may still be accepted later. Fence the start,
          // publish teardown immediately, then dispatch Stop on its independent
          // native queue so no late Connect can survive this failed attempt.
          connectionGeneration.current += 1;
          stopRequested.current = true;
          connectionStartGraceUntil.current = 0;
          stopGraceUntil.current = Date.now() + NATIVE_STOP_TIMEOUT_MS + 5000;
          updateConnectionOrigin(null);
          const stopping: ConnectionStatus = {
            ...statusRef.current,
            state: "disconnecting",
            stopPending: true,
            error: "",
            startedAt: 0,
            downloadRate: 0,
            uploadRate: 0,
            trafficAvailable: false,
            trafficRateReady: false,
          };
          statusRef.current = stopping;
          setStatus(stopping);
          try {
            await withReliabilityTimeout(
              BaryoVpnNative.stopVpnAsync(),
              5000,
              "VPN stop request",
            );
            await waitForNativeStopCompletion();
          } catch {
            // The state remains explicitly pending and native polling continues.
          }
          throw error;
        }
        if (
          stopRequested.current ||
          connectionGeneration.current !== generation
        ) {
          await BaryoVpnNative.stopVpnAsync();
        }
      })();
      connectInFlight.current = operation;
      try {
        await operation;
      } catch (error) {
        if (!stopRequested.current) {
          updateConnectionOrigin(null);
          connectionStartGraceUntil.current = 0;
          const message =
            error instanceof Error ? error.message : "Unable to start VPN.";
          const failed: ConnectionStatus = {
            ...EMPTY_STATUS,
            state: "error",
            error: message,
          };
          statusRef.current = failed;
          setStatus(failed);
        }
        throw error;
      } finally {
        if (connectInFlight.current === operation)
          connectInFlight.current = null;
      }
      return operation;
    },
    [
      profiles,
      selectedProfile,
      settings,
      subscriptions,
      updateConnectionOrigin,
    ],
  );
  const connect = useCallback(
    async (
      modeOverride?: VpnSettings["mode"],
      options?: { settingsOverride?: Partial<VpnSettings> },
    ) => {
      if (smartPause && !smartPauseOperation.current) {
        await BaryoVpnNative.cancelSmartPauseAsync().catch(() => undefined);
        setSmartPause(null);
        await AsyncStorage.removeItem(SMART_PAUSE_STORAGE_KEY);
      }
      return startConnection(modeOverride, options);
    },
    [smartPause, startConnection],
  );
  const disconnect = useCallback(async () => {
    const inFlight = disconnectInFlight.current;
    if (inFlight) {
      connectionGeneration.current += 1;
      stopRequested.current = true;
      await inFlight;
      return;
    }
    connectionGeneration.current += 1;
    stopRequested.current = true;
    connectionStartGraceUntil.current = 0;
    stopGraceUntil.current = Date.now() + NATIVE_STOP_TIMEOUT_MS + 5000;
    updateConnectionOrigin(null);
    const stopping: ConnectionStatus = {
      ...statusRef.current,
      state: "disconnecting",
      stopPending: Platform.OS === "android",
      error: "",
      startedAt: 0,
      downloadRate: 0,
      uploadRate: 0,
      trafficAvailable: false,
      trafficRateReady: false,
    };
    statusRef.current = stopping;
    setStatus(stopping);
    const operation = (async () => {
      try {
        if (Platform.OS === "android") {
          await withReliabilityTimeout(
            BaryoVpnNative.stopVpnAsync(),
            5000,
            "VPN stop request",
          );
          await waitForNativeStopCompletion();
        }
        statusRef.current = EMPTY_STATUS;
        setStatus(EMPTY_STATUS);
      } catch (error) {
        let nativeStatus: ConnectionStatus | null = null;
        if (Platform.OS === "android") {
          try {
            nativeStatus = BaryoVpnNative.getStatus();
          } catch {
            // Retain the explicit pending/error state if the bridge is unavailable.
          }
        }
        if (
          nativeStatus?.state === "disconnected" &&
          !nativeStatus.stopPending
        ) {
          statusRef.current = EMPTY_STATUS;
          setStatus(EMPTY_STATUS);
          return;
        }
        const nextStatus: ConnectionStatus =
          nativeStatus?.state === "connected"
            ? {
                ...nativeStatus,
                error: "The VPN stop request has not been confirmed yet.",
              }
            : nativeStatus?.state === "error"
              ? {
                  ...nativeStatus,
                  error:
                    nativeStatus.error || formatError(error, "VPN_RUNTIME"),
                }
              : nativeStatus
                ? {
                    ...stopping,
                    ...nativeStatus,
                    state: "disconnecting",
                    stopPending: true,
                    error: "",
                  }
                : {
                    ...EMPTY_STATUS,
                    state: "error",
                    error: formatError(error, "VPN_RUNTIME"),
                  };
        statusRef.current = nextStatus;
        setStatus(nextStatus);
        throw error;
      }
    })();
    disconnectInFlight.current = operation;
    try {
      await operation;
    } finally {
      if (disconnectInFlight.current === operation)
        disconnectInFlight.current = null;
    }
  }, [updateConnectionOrigin]);

  const cancelSmartPause = useCallback(async () => {
    if (smartPauseOperation.current) return;
    smartPauseOperation.current = true;
    try {
      if (Platform.OS === "android")
        await BaryoVpnNative.cancelSmartPauseAsync();
      setSmartPause(null);
      await AsyncStorage.removeItem(SMART_PAUSE_STORAGE_KEY);
    } finally {
      smartPauseOperation.current = false;
    }
  }, []);

  const startSmartPause = useCallback(
    async (minutes: 5 | 10 | 20 | 30) => {
      if (smartPauseOperation.current) return;
      if (Platform.OS !== "android")
        throw new Error("Smart Pause is available on Android only.");
      if (!selectedProfile)
        throw new Error("Choose a server before using Smart Pause.");
      if (settings.vpnScheduleEnabled)
        throw new Error(
          "Disable the daily VPN schedule before using Smart Pause.",
        );
      if (
        statusRef.current.state !== "connected" ||
        statusRef.current.stopPending
      )
        throw new Error(
          "Smart Pause can start only while the VPN is connected.",
        );
      const outbound = await getSecureOutbound(selectedProfile.id);
      if (!outbound)
        throw new Error(
          "The selected server data is unavailable. Import it again.",
        );
      const resumeAt = Date.now() + minutes * 60_000;
      const config = buildXrayConfig(selectedProfile, outbound, settings);
      const options = nativeOptions(selectedProfile, settings);
      smartPauseOperation.current = true;
      try {
        const exactAlarmAllowed =
          await BaryoVpnNative.canScheduleExactAlarmsAsync();
        if (!exactAlarmAllowed) {
          await BaryoVpnNative.openScheduleExactAlarmSettingsAsync();
          throw new Error(
            "Android opened Alarms & reminders for Baryo VPN. Allow exact alarms, return to Baryo VPN, then tap Smart Pause again.",
          );
        }
        await BaryoVpnNative.configureSmartPauseAsync(
          resumeAt,
          config,
          options,
        );
        const value = { resumeAt, profileId: selectedProfile.id };
        setSmartPause(value);
        await AsyncStorage.setItem(
          SMART_PAUSE_STORAGE_KEY,
          JSON.stringify(value),
        );
      } catch (error) {
        await BaryoVpnNative.cancelSmartPauseAsync().catch(() => undefined);
        throw error;
      } finally {
        smartPauseOperation.current = false;
      }
    },
    [selectedProfile, settings],
  );

  // This ref is set only by an explicit user selection, so restoring the last
  // profile on app launch never starts the VPN unexpectedly. Rapid selections
  // share one worker: every newer tap supersedes the previous pending start.
  useEffect(() => {
    const id = explicitSelectionForAutoStart.current;
    if (!id || !settings.autoStartOnConfigSelect || id !== selectedId) return;
    explicitSelectionForAutoStart.current = null;
    autoStartRequest.current = { id, revision: ++autoStartRevision.current };

    // Ask the current handoff to stop as soon as a newer selection arrives.
    // This does not delay or throttle the tap; it fences the obsolete start.
    if (autoStartWorker.current && statusRef.current.state === "connecting") {
      void disconnect().catch(() => undefined);
    }
    if (autoStartWorker.current) return;

    const run = async () => {
      while (autoStartRequest.current) {
        const request = autoStartRequest.current;
        autoStartRequest.current = null;
        const pendingConnect = connectInFlight.current;
        if (statusRef.current.state === "connecting") {
          await disconnect();
          await pendingConnect?.catch(() => undefined);
        }
        if (request.revision !== autoStartRevision.current) continue;
        if (statusRef.current.state === "connected") await disconnect();
        if (request.revision !== autoStartRevision.current) continue;
        await startConnection(undefined, { profileId: request.id });
      }
    };
    const worker = run().catch(() => {
      // The normal status/error pipeline remains the source of truth for UI.
    });
    autoStartWorker.current = worker;
    void worker.then(() => {
      if (autoStartWorker.current === worker) autoStartWorker.current = null;
    });
  }, [
    disconnect,
    selectedId,
    settings.autoStartOnConfigSelect,
    startConnection,
  ]);

  const updateSettings = useCallback(
    async (patch: Partial<VpnSettings>) => {
      const routingPatchRequested =
        patch.appPackages !== undefined || patch.appRoutingMode !== undefined;
      const normalizedPatch: Partial<VpnSettings> = { ...patch };
      if (routingPatchRequested) {
        const packages = normalizeAppPackages(
          patch.appPackages ?? settings.appPackages,
        );
        const mode = patch.appRoutingMode ?? settings.appRoutingMode;
        validateAppRouting(mode, packages);
        normalizedPatch.appPackages = packages;
        normalizedPatch.appRoutingMode = mode;
        // Ghost Mode and WebRTC Privacy Guard intentionally force every app
        // through the tunnel in applyGhostOverlay(). That used to make the UI
        // show "Exclude selected apps" while the effective native payload was
        // silently changed back to "all". An explicit allow/deny routing choice
        // is the user's stronger, direct request, so disable only the two
        // mutually-exclusive overlays atomically instead of hiding the policy.
        if (mode !== "all") {
          if (settings.ghostMode === true) normalizedPatch.ghostMode = false;
          if (settings.webrtcPrivacyGuard === true)
            normalizedPatch.webrtcPrivacyGuard = false;
        }
      }
      // Video Turbo Safe is a guarded platform default. It can only be changed
      // in a future migration after a tested native fallback is available.
      normalizedPatch.videoTurboSafe = true;
      if (patch.pingUrl !== undefined)
        normalizedPatch.pingUrl = normalizePingUrl(patch.pingUrl);
      if (patch.pingExpectedStatus !== undefined)
        normalizedPatch.pingExpectedStatus = normalizePingExpectedStatus(
          patch.pingExpectedStatus,
        );
      // Bypass is only meaningful when strict protection is off. Enforce this
      // at the provider boundary so every caller (UI, migration or future
      // automation) produces the same truthful state and native payload.
      if (
        patch.strictLeakProtection !== true &&
        (patch.allowBypass === true || patch.bypassPrivateNetworks === true)
      )
        normalizedPatch.strictLeakProtection = false;
      // Evaluate the effective state, not only fields present in this patch.
      // Otherwise an unrelated update could preserve a stale allowBypass=true
      // while Kill Switch is already enabled, leaving UI/storage/native out of
      // sync until the next app launch.
      // Ghost Mode routes every app through the tunnel, which is the opposite of
      // App Trigger ("VPN only for selected apps"). Never let the two silently
      // fight: enabling Ghost Mode pauses App Trigger, and App Trigger cannot be
      // switched on while Ghost Mode is active.
      const privacyChanged =
        patch.ghostMode !== undefined ||
        patch.ghostBlockStun !== undefined ||
        patch.webrtcPrivacyGuard !== undefined ||
        normalizedPatch.ghostMode !== undefined ||
        normalizedPatch.webrtcPrivacyGuard !== undefined;
      if (patch.ghostMode === true && settings.appTriggerEnabled === true)
        normalizedPatch.appTriggerEnabled = false;
      if (
        patch.appTriggerEnabled === true &&
        ((patch.ghostMode ?? settings.ghostMode) === true ||
          (patch.webrtcPrivacyGuard ?? settings.webrtcPrivacyGuard) === true)
      )
        throw new Error(
          "App Trigger routes only selected apps. Turn off Ghost Mode or WebRTC Privacy Guard first, because these protections require every app to use the VPN.",
        );
      const effectiveStrictLeakProtection =
        patch.strictLeakProtection ?? settings.strictLeakProtection ?? true;
      const effectiveKillSwitch = patch.killSwitch ?? settings.killSwitch;
      if (
        effectiveStrictLeakProtection ||
        effectiveKillSwitch ||
        patch.strictLeakProtection === true ||
        patch.killSwitch === true
      ) {
        normalizedPatch.allowBypass = false;
        if (effectiveStrictLeakProtection || effectiveKillSwitch)
          normalizedPatch.bypassPrivateNetworks = false;
      }
      // App Trigger only has meaning with an allowlist. Changing to All or
      // Exclude is valid and must not raise a blocking validation error.
      if (
        normalizedPatch.appRoutingMode !== undefined &&
        normalizedPatch.appRoutingMode !== "allowlist"
      ) {
        normalizedPatch.appTriggerEnabled = false;
      }
      const next = { ...settings, ...normalizedPatch };
      const routingChanged =
        routingPatchRequested &&
        (next.appRoutingMode !== settings.appRoutingMode ||
          !sameAppPackageSet(next.appPackages, settings.appPackages));
      // Web Turbo changes the generated Xray DNS/routing policy. Apply it to an
      // already-connected tunnel through the same serialized stop/start path
      // used by routing and privacy changes, rather than leaving the UI and
      // active runtime on different policies.
      const webTurboChanged = next.webTurboMode !== settings.webTurboMode;
      // Privacy overlays change the effective Xray config and Android TUN
      // policy just like app routing does. Persisting them without rebuilding
      // an active runtime leaves the old tunnel alive while the UI shows the
      // new policy. Reapply once through the serialized stop/start path.
      const effectivePrivacyChanged =
        privacyChanged &&
        (next.ghostMode !== settings.ghostMode ||
          next.ghostBlockStun !== settings.ghostBlockStun ||
          next.webrtcPrivacyGuard !== settings.webrtcPrivacyGuard);
      if (patch.accentTheme !== undefined) setAccentTheme(patch.accentTheme);
      if (
        Platform.OS === "android" &&
        (patch.startOnBoot !== undefined ||
          (privacyChanged && next.startOnBoot === true))
      ) {
        const outbound = selectedProfile
          ? await getSecureOutbound(selectedProfile.id)
          : null;
        if (next.startOnBoot && (!selectedProfile || !outbound))
          throw new Error(
            "Select a saved server before enabling Start on boot.",
          );
        const bootConfig =
          selectedProfile && outbound
            ? buildXrayConfig(selectedProfile, outbound, next)
            : null;
        await BaryoVpnNative.setStartOnBootAsync(
          next.startOnBoot,
          bootConfig,
          selectedProfile && outbound
            ? nativeOptions(selectedProfile, next)
            : null,
        );
      }
      if (
        Platform.OS === "android" &&
        (patch.vpnScheduleEnabled !== undefined ||
          patch.vpnScheduleOnMinutes !== undefined ||
          patch.vpnScheduleOffMinutes !== undefined ||
          (privacyChanged && next.vpnScheduleEnabled === true))
      ) {
        const outbound = selectedProfile
          ? await getSecureOutbound(selectedProfile.id)
          : null;
        if (next.vpnScheduleEnabled && (!selectedProfile || !outbound))
          throw new Error(
            "Select a saved server before enabling the VPN schedule.",
          );
        const scheduleConfig =
          selectedProfile && outbound
            ? buildXrayConfig(selectedProfile, outbound, next)
            : null;
        await BaryoVpnNative.configureVpnScheduleAsync(
          next.vpnScheduleEnabled === true,
          next.vpnScheduleOnMinutes ?? 480,
          next.vpnScheduleOffMinutes ?? 1380,
          scheduleConfig,
          selectedProfile && outbound
            ? nativeOptions(selectedProfile, next)
            : null,
        );
        if (next.vpnScheduleEnabled && selectedProfile) {
          scheduleProfileSyncKey.current = [
            selectedProfile.id,
            selectedProfile.updatedAt,
            selectedProfile.configFingerprint ?? "",
            next.vpnScheduleOnMinutes ?? 480,
            next.vpnScheduleOffMinutes ?? 1380,
          ].join(":");
        } else if (!next.vpnScheduleEnabled) {
          scheduleProfileSyncKey.current = null;
        }
      }
      if (
        Platform.OS === "android" &&
        (normalizedPatch.appTriggerEnabled !== undefined ||
          patch.appTriggerGraceSeconds !== undefined ||
          patch.appPackages !== undefined ||
          patch.appRoutingMode !== undefined)
      ) {
        const outbound = selectedProfile
          ? await getSecureOutbound(selectedProfile.id)
          : null;
        if (next.appTriggerEnabled && (!selectedProfile || !outbound))
          throw new Error("Select a saved server before enabling App Trigger.");
        if (next.appTriggerEnabled && next.appRoutingMode !== "allowlist")
          throw new Error(
            "App Trigger requires Only selected apps routing with at least one selected app.",
          );
        if (next.appTriggerEnabled && next.appPackages.length === 0)
          throw new Error(
            "Select at least one app before enabling App Trigger.",
          );
        const triggerConfig =
          selectedProfile && outbound
            ? buildXrayConfig(selectedProfile, outbound, next)
            : null;
        await BaryoVpnNative.configureAppTriggerAsync(
          next.appTriggerEnabled === true,
          triggerConfig,
          selectedProfile && outbound
            ? nativeOptions(selectedProfile, next)
            : null,
        );
      }
      if (
        Platform.OS === "android" &&
        (patch.subscriptionRefreshEnabled !== undefined ||
          patch.subscriptionRefreshIntervalMinutes !== undefined ||
          patch.subscriptionRefreshWifiOnly !== undefined)
      )
        await configureScheduledRefresh(next, subscriptions);
      setSettings(next);
      await persistSettings(next);

      // Android's VpnService.Builder applies app and privacy policy only when
      // establish() creates the TUN interface. Persisting either setting alone
      // therefore leaves an already-connected VPN on the old policy. Rebuild
      // only for a real effective change, and roll back on failure.
      const shouldReapplyRuntimePolicy =
        (routingChanged || effectivePrivacyChanged || webTurboChanged) &&
        Platform.OS === "android" &&
        next.mode === "vpn" &&
        statusRef.current.state === "connected" &&
        !connectInFlight.current &&
        !disconnectInFlight.current &&
        selectedProfile !== null;
      if (shouldReapplyRuntimePolicy) {
        try {
          await disconnect();
          await startConnection(undefined, { settingsOverride: next });
        } catch (error) {
          setSettings(settings);
          await persistSettings(settings);
          try {
            await startConnection(undefined, { settingsOverride: settings });
          } catch {
            // Keep the original reconnect error visible if recovery also fails.
          }
          throw error;
        }
      }
    },
    [
      configureScheduledRefresh,
      disconnect,
      selectedProfile,
      setAccentTheme,
      settings,
      startConnection,
      subscriptions,
    ],
  );

  const runDnaOperation = useCallback(
    async (dna: DnaProfile, startTunnel: boolean) => {
      if (dnaOperationInFlight.current) return dnaOperationInFlight.current;
      const operation = (async () => {
        const targetProfile = profiles.find(
          (profile) => profile.id === dna.profileId,
        );
        if (!targetProfile)
          throw new Error(
            "Choose a saved local VPN profile for this DNA first.",
          );
        if (
          targetProfile.protectedPolicy?.locked &&
          !targetProfile.protectedPolicy.allowSettingsEditing
        )
          throw new Error(
            "This protected profile does not permit applying custom network settings.",
          );

        if (
          startTunnel &&
          statusRef.current.state === "connected" &&
          connectionOriginRef.current?.kind === "dna" &&
          connectionOriginRef.current.dnaId === dna.id
        )
          return true;

        const wasRunning =
          statusRef.current.state === "connected" ||
          statusRef.current.state === "connecting" ||
          statusRef.current.state === "disconnecting" ||
          statusRef.current.stopPending ||
          connectInFlight.current !== null;
        if (wasRunning) {
          const confirmed = await new Promise<boolean>((resolve) => {
            Alert.alert(
              startTunnel ? "Switch to DNA connection?" : "Apply DNA settings?",
              `The current tunnel will be stopped before ${startTunnel ? "connecting with" : "applying"} ${dna.name}.`,
              [
                {
                  text: "Cancel",
                  style: "cancel",
                  onPress: () => resolve(false),
                },
                {
                  text: startTunnel ? "Connect via DNA" : "Apply safely",
                  onPress: () => resolve(true),
                },
              ],
              { cancelable: true, onDismiss: () => resolve(false) },
            );
          });
          if (!confirmed) return false;
        }

        const previousSettings = settings;
        const previousSelectedId = selectedIdRef.current;
        const pendingConnect = connectInFlight.current;
        if (wasRunning || pendingConnect) {
          await disconnect();
          await pendingConnect?.catch(() => undefined);
          if (Platform.OS === "android") {
            const nativeStatus = BaryoVpnNative.getStatus();
            if (
              nativeStatus.state !== "disconnected" ||
              nativeStatus.stopPending
            )
              throw new Error(
                "Android has not confirmed that the previous VPN tunnel stopped. DNA was not applied.",
              );
          }
        }

        try {
          await updateSettings(dna.settings);
          await selectProfile(dna.profileId as string, {
            suppressAutoStart: true,
          });
          if (startTunnel) {
            await startConnection(undefined, {
              profileId: dna.profileId as string,
              settingsOverride: dna.settings,
              origin: {
                kind: "dna",
                dnaId: dna.id,
                dnaName: dna.name,
              },
            });
          }
          return true;
        } catch (error) {
          updateConnectionOrigin(null);
          try {
            await updateSettings(previousSettings);
            if (
              previousSelectedId &&
              profiles.some((profile) => profile.id === previousSelectedId)
            )
              await selectProfile(previousSelectedId, {
                suppressAutoStart: true,
              });
          } catch {
            // Keep the original failure visible; rollback is best-effort.
          }
          throw error;
        }
      })();
      dnaOperationInFlight.current = operation;
      try {
        return await operation;
      } finally {
        if (dnaOperationInFlight.current === operation)
          dnaOperationInFlight.current = null;
      }
    },
    [
      startConnection,
      disconnect,
      profiles,
      selectProfile,
      settings,
      updateSettings,
      updateConnectionOrigin,
    ],
  );

  const activateDna = useCallback(
    (dna: DnaProfile) => runDnaOperation(dna, false),
    [runDnaOperation],
  );
  const connectViaDna = useCallback(
    (dna: DnaProfile) => runDnaOperation(dna, true),
    [runDnaOperation],
  );

  const clearLogs = useCallback(() => {
    if (Platform.OS === "android") BaryoVpnNative.clearLogs();
    lastLogRevision.current = null;
    setLogsLoaded(true);
    setLogs([]);
  }, []);

  const openAndroidVpnSettings = useCallback(async () => {
    if (Platform.OS !== "android")
      throw new Error(
        "Android VPN system settings are available only on Android.",
      );
    await BaryoVpnNative.openAndroidVpnSettingsAsync();
  }, []);

  const requestBatteryOptimizationExemption = useCallback(async () => {
    if (Platform.OS !== "android")
      throw new Error(
        "Background battery settings are available only on Android.",
      );
    await BaryoVpnNative.requestBatteryOptimizationExemptionAsync();
  }, []);

  const value = useMemo<VpnContextValue>(
    () => ({
      loaded,
      startupError,
      retryStartup,
      profiles,
      subscriptions,
      refreshingSubscriptionId,
      selectedId,
      settings,
      connectionOrigin,
      selectedProfile,
      selectProfile,
      markProfileSeen: markSeen,
      importProfiles,
      removeProfile,
      removeProfiles,
      rename,
      duplicateProfile,
      updateEndpoint,
      loadTransport,
      updateTransport,
      setNetworkPolicy,
      setFallbackChain,
      makeDefault,
      exportBackup,
      importBackup,
      exportConfigTransfer,
      importConfigTransfer,
      addSubscription,
      refreshSubscription,
      removeSubscription,
      restoreSubscription,
      updateSubscriptionPolicy: updateSubscriptionPolicyAction,
      renameSubscription: renameSubscriptionSource,
      updateSubscriptionSource,
      test,
      cancelPing,
      connect,
      activateDna,
      connectViaDna,
      disconnect,
      updateSettings,
      openAndroidVpnSettings,
      requestBatteryOptimizationExemption,
      smartPause,
      startSmartPause,
      cancelSmartPause,
    }),
    [
      addSubscription,
      activateDna,
      connect,
      connectViaDna,
      connectionOrigin,
      disconnect,
      duplicateProfile,
      importProfiles,
      loaded,
      loadTransport,
      makeDefault,
      markSeen,
      openAndroidVpnSettings,
      profiles,
      refreshingSubscriptionId,
      refreshSubscription,
      removeProfile,
      removeProfiles,
      removeSubscription,
      rename,
      renameSubscriptionSource,
      requestBatteryOptimizationExemption,
      retryStartup,
      startupError,
      selectProfile,
      selectedId,
      selectedProfile,
      exportBackup,
      importBackup,
      exportConfigTransfer,
      importConfigTransfer,
      restoreSubscription,
      setNetworkPolicy,
      setFallbackChain,
      settings,
      subscriptions,
      test,
      cancelPing,
      updateEndpoint,
      updateTransport,
      updateSettings,
      updateSubscriptionPolicyAction,
      updateSubscriptionSource,
      smartPause,
      startSmartPause,
      cancelSmartPause,
    ],
  );
  const settingsValue = useMemo<VpnSettingsContextValue>(
    () => ({ settings }),
    [settings],
  );
  const serversValue = useMemo<VpnServersContextValue>(
    () => ({
      profiles,
      subscriptions,
      refreshingSubscriptionId,
      selectedId,
      selectProfile,
      markProfileSeen: markSeen,
      removeProfile,
      removeProfiles,
      makeDefault,
      duplicateProfile,
      test,
      cancelPing,
      refreshSubscription,
      removeSubscription,
      addSubscription,
      renameSubscription: renameSubscriptionSource,
      updateSubscriptionPolicy: updateSubscriptionPolicyAction,
      updateSubscriptionSource,
    }),
    [
      addSubscription,
      cancelPing,
      duplicateProfile,
      makeDefault,
      markSeen,
      profiles,
      refreshingSubscriptionId,
      refreshSubscription,
      removeProfile,
      removeProfiles,
      removeSubscription,
      renameSubscriptionSource,
      selectProfile,
      selectedId,
      subscriptions,
      test,
      updateSubscriptionPolicyAction,
      updateSubscriptionSource,
    ],
  );
  const dnaValue = useMemo<VpnDnaContextValue>(
    () => ({ profiles, selectedId, settings, activateDna, connectViaDna }),
    [activateDna, connectViaDna, profiles, selectedId, settings],
  );
  const runtimeValue = useMemo<VpnRuntimeContextValue>(
    () => ({ status, logs, logsLoaded, clearLogs }),
    [clearLogs, logs, logsLoaded, status],
  );
  const connectionStateValue = useMemo<VpnConnectionStateValue>(
    () => ({
      state: status.state,
      stopPending: status.stopPending,
      profileName: status.profileName,
      error: status.error,
      startedAt: status.startedAt,
    }),
    [
      status.error,
      status.profileName,
      status.startedAt,
      status.state,
      status.stopPending,
    ],
  );
  return (
    <VpnContext.Provider value={value}>
      <VpnRuntimeContext.Provider value={runtimeValue}>
        <VpnConnectionStateContext.Provider value={connectionStateValue}>
          <VpnServersContext.Provider value={serversValue}>
            <VpnSettingsContext.Provider value={settingsValue}>
              <VpnDnaContext.Provider value={dnaValue}>
                {children}
              </VpnDnaContext.Provider>
            </VpnSettingsContext.Provider>
          </VpnServersContext.Provider>
        </VpnConnectionStateContext.Provider>
      </VpnRuntimeContext.Provider>
    </VpnContext.Provider>
  );
}

export function useVpn() {
  const context = useContext(VpnContext);
  if (!context) throw new Error("useVpn must be used inside VpnProvider.");
  return context;
}

export function useDnaVpn() {
  const context = useContext(VpnDnaContext);
  if (!context) throw new Error("useDnaVpn must be used inside VpnProvider.");
  return context;
}

export function useVpnRuntime() {
  const context = useContext(VpnRuntimeContext);
  if (!context)
    throw new Error("useVpnRuntime must be used inside VpnProvider.");
  return context;
}

export function useVpnConnectionState() {
  const context = useContext(VpnConnectionStateContext);
  if (!context)
    throw new Error("useVpnConnectionState must be used inside VpnProvider.");
  return context;
}

export function useVpnServers() {
  const context = useContext(VpnServersContext);
  if (!context)
    throw new Error("useVpnServers must be used inside VpnProvider.");
  return context;
}

export function useVpnSettings() {
  const context = useContext(VpnSettingsContext);
  if (!context)
    throw new Error("useVpnSettings must be used inside VpnProvider.");
  return context;
}
