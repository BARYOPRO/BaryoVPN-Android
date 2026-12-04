import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import { useCallback, useEffect, useMemo, useState } from "react";

const STORAGE_KEY = "@baryovpn/feature-discovery/v1";

/** Stable IDs for user-visible capabilities. Add future features here. */
export const FEATURE_IDS = {
  adaptiveLatency: "adaptive-latency",
  reliableUpdates: "reliable-updates",
} as const;

type SeenMap = Record<string, boolean>;

function releaseKey(featureId: string) {
  const version = Constants.expoConfig?.version ?? "unknown";
  return `${version}:${featureId}`;
}

/**
 * Tracks feature discovery per app version. A feature can be marked as seen
 * without changing any VPN setting or affecting the connection lifecycle.
 */
export function useFeatureDiscovery() {
  const [seen, setSeen] = useState<SeenMap>({});
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (cancelled) return;
        try {
          const parsed = raw ? (JSON.parse(raw) as SeenMap) : {};
          setSeen(parsed && typeof parsed === "object" ? parsed : {});
        } catch {
          setSeen({});
        }
      })
      .catch(() => setSeen({}))
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const isNew = useCallback(
    (featureId: string) => loaded && !seen[releaseKey(featureId)],
    [loaded, seen],
  );

  const markSeen = useCallback((featureId: string) => {
    const key = releaseKey(featureId);
    setSeen((current) => {
      if (current[key]) return current;
      const next = { ...current, [key]: true };
      void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  return useMemo(
    () => ({ isNew, markSeen, loaded }),
    [isNew, markSeen, loaded],
  );
}
