import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";

import BaryoVpnNative from "@/modules/baryo-vpn-native/src/BaryoVpnNativeModule";

import type {
  ImportedProfile,
  NetworkPolicy,
  ServerProfile,
  SubscriptionFormat,
  SubscriptionImportSummary,
  SubscriptionQuota,
  SubscriptionSource,
  VpnSettings,
} from "./types";
import { DEFAULT_SETTINGS } from "./types";
import { profileIdentity, sortProfilesNewestFirst } from "./selection";
import {
  needsSettingsMigration,
  normalizePersistedSettings,
} from "./settings-normalization";
import {
  applyTransportEditorState,
  readTransportEditorState,
  type TransportEditorState,
} from "./transport-editor";
import { BaryoError } from "../../shared/_core/errors";

const PROFILES_KEY = "baryo.profiles.v1";
const SUBSCRIPTIONS_KEY = "baryo.subscriptions.v1";
const SETTINGS_KEY = "baryo.settings.v1";
const SELECTED_PROFILE_KEY = "baryo.selected-profile.v1";
const WEB_SECRET_PREFIX = "baryo.secret.v1.";

function newId() {
  return `profile-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}
function subscriptionId() {
  return `subscription-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}
function outboundFingerprint(outbound: Record<string, unknown>) {
  const canonical = (value: unknown): string =>
    Array.isArray(value)
      ? `[${value.map(canonical).join(",")}]`
      : value && typeof value === "object"
        ? `{${Object.entries(value as Record<string, unknown>)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
            .join(",")}}`
        : JSON.stringify(value);
  let hash = 2166136261;
  for (const character of canonical(outbound)) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function outboundContinuityFingerprint(outbound: Record<string, unknown>) {
  const stripEndpoint = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(stripEndpoint);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([key]) => key !== "address" && key !== "port")
        .map(([key, item]) => [key, stripEndpoint(item)]),
    );
  };
  return outboundFingerprint(stripEndpoint(outbound) as Record<string, unknown>);
}

function normalizeMetadata(value: string | undefined) {
  return (value ?? "")
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase();
}

function uniqueProfileName(requested: string | undefined, used: Set<string>) {
  const base = requested?.trim() || "Miscellaneous";
  let candidate = base;
  let suffix = 2;
  while (used.has(normalizeMetadata(candidate))) {
    candidate = `${base} ${suffix}`;
    suffix += 1;
  }
  used.add(normalizeMetadata(candidate));
  return candidate;
}

function metadataFingerprint(
  profile: Pick<ImportedProfile, "name" | "description">,
) {
  const value = `${normalizeMetadata(profile.name)}\n${normalizeMetadata(profile.description)}`;
  let hash = 2166136261;
  for (const character of value) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function assertProfileEditable(
  profile: ServerProfile,
  area: "general" | "transport" | "network",
) {
  const policy = profile.protectedPolicy;
  if (!policy?.locked) return;
  if (policy.expiresAt && Date.now() >= policy.expiresAt)
    throw new Error("This protected profile has expired.");
  if (area === "transport" && !policy.allowTransportEditing)
    throw new Error(
      "This protected profile locks Transport and XHTTP settings.",
    );
  if (area === "network" && !policy.allowSettingsEditing)
    throw new Error("This protected profile locks its network policy.");
  if (area === "general" && !policy.allowEditing)
    throw new Error("This protected profile is read-only.");
}

function readArray<T>(value: string | null): T[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export async function loadProfiles(): Promise<ServerProfile[]> {
  const value = await AsyncStorage.getItem(PROFILES_KEY);
  return readArray<ServerProfile>(value);
}

export function protectedProfileBlockReason(
  profile: ServerProfile,
  now = Date.now(),
): "expired" | "quota-exceeded" | undefined {
  const policy = profile.protectedPolicy;
  if (!policy?.locked) return undefined;
  if (policy.blockedReason) return policy.blockedReason;
  if (policy.expiresAt && now >= policy.expiresAt) return "expired";
  if (
    policy.quotaBytes !== undefined &&
    (policy.consumedBytes ?? 0) >= policy.quotaBytes
  )
    return "quota-exceeded";
  return undefined;
}


// AsyncStorage has no transaction primitive. Every public profile/subscription
// read-modify-write operation therefore runs through one FIFO queue. Readers and
// persistSettings intentionally remain independent.
let mutationTail: Promise<void> = Promise.resolve();
function enqueueMutation<T>(task: () => Promise<T>): Promise<T> {
  const next = mutationTail.then(task, task);
  mutationTail = next.then(() => undefined, () => undefined);
  return next;
}

async function recordProtectedUsageImpl(
  id: string,
  additionalBytes: number,
) {
  if (!Number.isFinite(additionalBytes) || additionalBytes <= 0)
    return loadProfiles();
  const profiles = await loadProfiles();
  const current = profiles.find((profile) => profile.id === id);
  if (!current?.protectedPolicy?.locked) return profiles;
  const policy = current.protectedPolicy;
  const consumedBytes =
    Math.max(0, policy.consumedBytes ?? 0) + Math.floor(additionalBytes);
  const blockedReason: "expired" | "quota-exceeded" | undefined =
    policy.expiresAt && Date.now() >= policy.expiresAt
      ? "expired"
      : policy.quotaBytes !== undefined && consumedBytes >= policy.quotaBytes
        ? "quota-exceeded"
        : undefined;
  const next = profiles.map((profile) =>
    profile.id === id
      ? {
          ...profile,
          updatedAt: Date.now(),
          protectedPolicy: {
            ...policy,
            consumedBytes,
            ...(blockedReason ? { blockedReason } : {}),
          },
        }
      : profile,
  );
  await persistProfiles(next);
  return next;
}

export async function loadSelectedProfileId(): Promise<string | null> {
  return AsyncStorage.getItem(SELECTED_PROFILE_KEY);
}

async function persistSelectedProfileIdImpl(id: string | null) {
  if (id) await AsyncStorage.setItem(SELECTED_PROFILE_KEY, id);
  else await AsyncStorage.removeItem(SELECTED_PROFILE_KEY);
}

async function persistProfiles(profiles: ServerProfile[]) {
  await AsyncStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
}

async function runInBatches<T>(
  items: T[],
  worker: (item: T) => Promise<void>,
  batchSize = 32,
) {
  for (let index = 0; index < items.length; index += batchSize) {
    await Promise.all(items.slice(index, index + batchSize).map(worker));
    // Give React Native a frame between Keystore batches. Large subscriptions
    // must not monopolize the JS thread or look like a frozen app.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
}

async function saveSecureOutboundsBatch(
  entries: Array<{ id: string; outbound: Record<string, unknown> }>,
) {
  if (Platform.OS !== "android") {
    await Promise.all(
      entries.map(({ id, outbound }) => saveSecureOutbound(id, outbound)),
    );
    return;
  }
  await BaryoVpnNative.saveSecretsBatchAsync(
    JSON.stringify(
      entries.map(({ id, outbound }) => ({
        key: id,
        value: JSON.stringify(outbound),
      })),
    ),
  );
}

async function saveSecureOutboundsInBatches(
  entries: Array<{ id: string; outbound: Record<string, unknown> }>,
  batchSize = 32,
) {
  for (let index = 0; index < entries.length; index += batchSize) {
    await saveSecureOutboundsBatch(entries.slice(index, index + batchSize));
    // Yield between native commits so a large import remains interruptible.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
}

function importedIdentity(input: ImportedProfile) {
  return `${profileIdentity(input)}|${JSON.stringify(input.outbound)}`;
}

function uniqueImportedProfiles(inputs: ImportedProfile[]) {
  const seen = new Set<string>();
  return inputs.filter((input) => {
    const key = importedIdentity(input);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function saveImportedProfilesImpl(
  inputs: ImportedProfile[],
  options?: { makeDefault?: boolean; sourceId?: string },
): Promise<ServerProfile[]> {
  inputs = uniqueImportedProfiles(inputs);
  if (!inputs.length) return loadProfiles();
  const existing = await loadProfiles();
  const existingKeys = new Set(
    existing.map(
      (profile) =>
        `${profile.protocol}|${profile.host.toLowerCase()}|${profile.port}`,
    ),
  );
  const now = Date.now();
  const shouldMakeDefault =
    Boolean(options?.makeDefault) || existing.length === 0;
  const usedNames = new Set(existing.map((profile) => normalizeMetadata(profile.name)));
  const added: Array<{ profile: ServerProfile; input: ImportedProfile }> = [];
  for (const input of inputs) {
    const key = `${input.protocol}|${input.host.toLowerCase()}|${input.port}`;
    if (existingKeys.has(key)) continue;
    existingKeys.add(key);
    added.push({
      profile: {
        id: newId(),
        name: uniqueProfileName(input.name, usedNames),
        protocol: input.protocol,
        host: input.host,
        port: input.port,
        createdAt: now + added.length,
        updatedAt: now + added.length,
        isDefault: shouldMakeDefault && !added.length,
        configFingerprint: outboundFingerprint(input.outbound),
        metadataFingerprint: metadataFingerprint(input),
        changeState: "new",
        changeDetectedAt: now + added.length,
        kind: input.kind ?? "xray",
        ...(input.networkPolicy ? { networkPolicy: input.networkPolicy } : {}),
        ...(input.protectedPolicy
          ? { protectedPolicy: input.protectedPolicy }
          : {}),
        ...(options?.sourceId ? { sourceId: options.sourceId } : {}),
      },
      input,
    });
  }
  if (!added.length) return existing;
  try {
    await saveSecureOutboundsInBatches(
      added.map(({ profile, input }) => ({
        id: profile.id,
        outbound: input.outbound,
      })),
    );
  } catch (error) {
    // Metadata is not persisted until every secure batch succeeds. If a
    // recoverable write error occurs, remove any batches that did land.
    await runInBatches(added, ({ profile }) =>
      deleteSecureOutbound(profile.id),
    ).catch(() => undefined);
    throw error;
  }
  const profiles = sortProfilesNewestFirst([
    ...added.map(({ profile }) => profile),
    ...existing.map((item) => ({
      ...item,
      isDefault: added.some(({ profile }) => profile.isDefault)
        ? false
        : item.isDefault,
    })),
  ]);
  await persistProfiles(profiles);
  return profiles;
}

async function saveImportedProfileImpl(
  input: ImportedProfile,
  options?: { makeDefault?: boolean; sourceId?: string },
): Promise<ServerProfile> {
  const existing = await loadProfiles();
  const now = Date.now();
  const usedNames = new Set(existing.map((profile) => normalizeMetadata(profile.name)));
  const profile: ServerProfile = {
    id: newId(),
    name: uniqueProfileName(input.name, usedNames),
    ...(input.description ? { description: input.description } : {}),
    protocol: input.protocol,
    host: input.host,
    port: input.port,
    createdAt: now,
    updatedAt: now,
    configFingerprint: outboundFingerprint(input.outbound),
    metadataFingerprint: metadataFingerprint(input),
    changeState: "new",
    changeDetectedAt: now,
    isDefault: Boolean(options?.makeDefault) || !existing.length,
    kind: input.kind ?? "xray",
    ...(input.networkPolicy ? { networkPolicy: input.networkPolicy } : {}),
    ...(input.protectedPolicy
      ? { protectedPolicy: input.protectedPolicy }
      : {}),
    ...(options?.sourceId ? { sourceId: options.sourceId } : {}),
  };
  // New imports are intentionally prepended so the newest profile stays visible at the top.
  const profiles = profile.isDefault
    ? sortProfilesNewestFirst([
        profile,
        ...existing.map((item) => ({ ...item, isDefault: false })),
      ])
    : sortProfilesNewestFirst([profile, ...existing]);
  await saveSecureOutbound(profile.id, input.outbound);
  await persistProfiles(profiles);
  return profile;
}

async function markProfileSeenImpl(id: string) {
  const profiles = (await loadProfiles()).map((profile) =>
    profile.id === id
      ? { ...profile, changeState: undefined, changeDetectedAt: undefined }
      : profile,
  );
  await persistProfiles(profiles);
  return profiles;
}

async function renameProfileImpl(id: string, name: string) {
  const current = (await loadProfiles()).find((profile) => profile.id === id);
  if (current) assertProfileEditable(current, "general");
  const profiles = (await loadProfiles()).map((profile) =>
    profile.id === id
      ? { ...profile, name: name.trim() || profile.name, updatedAt: Date.now() }
      : profile,
  );
  await persistProfiles(profiles);
  return profiles;
}

async function updateProfileNetworkPolicyImpl(
  id: string,
  networkPolicy: NetworkPolicy,
) {
  const current = (await loadProfiles()).find((profile) => profile.id === id);
  if (current) assertProfileEditable(current, "network");
  const profiles = (await loadProfiles()).map((profile) =>
    profile.id === id
      ? { ...profile, networkPolicy, updatedAt: Date.now() }
      : profile,
  );
  await persistProfiles(profiles);
  return profiles;
}

async function updateProfileEndpointImpl(
  id: string,
  host: string,
  port: number,
) {
  const nextHost = host.trim();
  if (!nextHost || !Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("Enter a valid host and a port from 1 to 65535.");
  const profile = (await loadProfiles()).find((item) => item.id === id);
  if (!profile) throw new Error("This profile is no longer available.");
  assertProfileEditable(profile, "general");
  const outbound = await getSecureOutbound(id);
  if (!outbound)
    throw new Error(
      "Secure profile data is unavailable. Import the server again.",
    );
  const next = JSON.parse(JSON.stringify(outbound)) as Record<string, unknown>;
  const settings = (
    next.settings && typeof next.settings === "object" ? next.settings : {}
  ) as Record<string, unknown>;
  const list =
    profile.protocol === "vless" || profile.protocol === "vmess"
      ? settings.vnext
      : settings.servers;
  if (Array.isArray(list) && list[0] && typeof list[0] === "object") {
    (list[0] as Record<string, unknown>).address = nextHost;
    (list[0] as Record<string, unknown>).port = port;
  } else {
    settings.address = nextHost;
    settings.port = port;
  }
  next.settings = settings;
  await saveSecureOutbound(id, next);
  const profiles = (await loadProfiles()).map((item) =>
    item.id === id
      ? { ...item, host: nextHost, port, updatedAt: Date.now() }
      : item,
  );
  await persistProfiles(profiles);
  return profiles;
}

/** Returns a deliberately non-sensitive projection; UUIDs, passwords and keys are never returned. */
export async function loadProfileTransport(id: string) {
  const profile = (await loadProfiles()).find((item) => item.id === id);
  if (!profile) throw new Error("This profile is no longer available.");
  const outbound = await getSecureOutbound(id);
  if (!outbound)
    throw new Error(
      "Secure profile data is unavailable. Import the server again.",
    );
  return readTransportEditorState(outbound);
}

/** Updates only outbound.streamSettings. The credentials in outbound.settings are intentionally untouched. */
async function updateProfileTransportImpl(
  id: string,
  state: TransportEditorState,
) {
  const profile = (await loadProfiles()).find((item) => item.id === id);
  if (!profile) throw new Error("This profile is no longer available.");
  assertProfileEditable(profile, "transport");
  const outbound = await getSecureOutbound(id);
  if (!outbound)
    throw new Error(
      "Secure profile data is unavailable. Import the server again.",
    );
  const next = applyTransportEditorState(outbound, state, profile.protocol);
  await saveSecureOutbound(id, next);
  const profiles = (await loadProfiles()).map((item) =>
    item.id === id ? { ...item, updatedAt: Date.now() } : item,
  );
  await persistProfiles(profiles);
  return profiles;
}

async function updateProfileFallbackChainImpl(
  id: string,
  fallbackProfileIds: string[],
) {
  const profiles = await loadProfiles();
  if (!profiles.some((profile) => profile.id === id))
    throw new BaryoError("PROFILE", "This profile is no longer available.");
  const knownIds = new Set(profiles.map((profile) => profile.id));
  const unique = [
    ...new Set(
      fallbackProfileIds.filter(
        (value) => value && value !== id && knownIds.has(value),
      ),
    ),
  ];
  const next = profiles.map((profile) =>
    profile.id === id
      ? { ...profile, fallbackProfileIds: unique, updatedAt: Date.now() }
      : profile,
  );
  await persistProfiles(next);
  return next;
}

async function setDefaultProfileImpl(id: string) {
  const current = await loadProfiles();
  if (!current.some((profile) => profile.id === id))
    throw new BaryoError("PROFILE", "This profile is no longer available.");
  const profiles = current.map((profile) => ({
    ...profile,
    isDefault: profile.id === id,
    updatedAt: profile.id === id ? Date.now() : profile.updatedAt,
  }));
  await persistProfiles(profiles);
  return profiles;
}

async function deleteProfileImpl(id: string) {
  const remaining = (await loadProfiles()).filter(
    (profile) => profile.id !== id,
  );
  if (remaining.length && !remaining.some((profile) => profile.isDefault))
    remaining[0] = { ...remaining[0], isDefault: true };
  await deleteSecureOutbound(id);
  await persistProfiles(remaining);
  return remaining;
}

async function deleteProfilesImpl(ids: string[]) {
  const selected = new Set(ids.filter(Boolean));
  if (!selected.size) return loadProfiles();
  const profiles = await loadProfiles();
  const remaining = profiles.filter((profile) => !selected.has(profile.id));
  if (remaining.length && !remaining.some((profile) => profile.isDefault))
    remaining[0] = { ...remaining[0], isDefault: true };
  await runInBatches(
    profiles.filter((profile) => selected.has(profile.id)),
    async (profile) => deleteSecureOutbound(profile.id),
  );
  await persistProfiles(remaining);
  return remaining;
}

async function updateProfileTestImpl(
  id: string,
  lastPing?: number,
  result?: { status?: number | null; error?: string },
) {
  const profiles = (await loadProfiles()).map((profile) => {
    if (profile.id !== id) return profile;
    const history = [
      ...(profile.testHistory ?? []),
      ...(typeof lastPing === "number" ? [lastPing] : []),
    ].slice(-8);
    return {
      ...profile,
      lastPing,
      lastPingStatus: result?.status ?? undefined,
      lastPingError: result?.error || undefined,
      lastTestedAt: Date.now(),
      testHistory: history,
    };
  });
  await persistProfiles(profiles);
  return profiles;
}

export async function loadSubscriptions(): Promise<SubscriptionSource[]> {
  const value = await AsyncStorage.getItem(SUBSCRIPTIONS_KEY);
  return readArray<SubscriptionSource>(value);
}

async function persistSubscriptions(sources: SubscriptionSource[]) {
  await AsyncStorage.setItem(SUBSCRIPTIONS_KEY, JSON.stringify(sources));
}

async function createSubscriptionImpl(
  name: string,
  url: string,
): Promise<SubscriptionSource> {
  const now = Date.now();
  const source: SubscriptionSource = {
    id: subscriptionId(),
    name: name.trim() || "New subscription",
    createdAt: now,
    updatedAt: now,
    profileCount: 0,
  };
  await saveSecret(`subscription.${source.id}`, url);
  await persistSubscriptions([...(await loadSubscriptions()), source]);
  return source;
}

export async function getSubscriptionUrl(id: string) {
  return getSecret(`subscription.${id}`);
}

async function renameSubscriptionImpl(id: string, name: string) {
  const subscriptions = (await loadSubscriptions()).map((source) =>
    source.id === id
      ? { ...source, name: name.trim() || source.name, updatedAt: Date.now() }
      : source,
  );
  await persistSubscriptions(subscriptions);
  return subscriptions;
}

async function updateSubscriptionImpl(
  id: string,
  name: string,
  url: string,
) {
  const subscriptions = (await loadSubscriptions()).map((source) =>
    source.id === id
      ? { ...source, name: name.trim() || source.name, updatedAt: Date.now() }
      : source,
  );
  await saveSecret(`subscription.${id}`, url);
  await persistSubscriptions(subscriptions);
  return subscriptions;
}

async function updateSubscriptionPolicyImpl(
  id: string,
  patch: Pick<
    SubscriptionSource,
    "wifiOnlyRefresh" | "allowFallback" | "includeInRecommendations"
  >,
) {
  const subscriptions = (await loadSubscriptions()).map((source) =>
    source.id === id ? { ...source, ...patch, updatedAt: Date.now() } : source,
  );
  await persistSubscriptions(subscriptions);
  return subscriptions;
}

async function createSubscriptionRestorePointImpl(sourceId: string) {
  const profiles = (await loadProfiles()).filter(
    (profile) => profile.sourceId === sourceId,
  );
  const snapshot = await Promise.all(
    profiles.map(async (metadata) => ({
      metadata,
      outbound: await getSecureOutbound(metadata.id),
    })),
  );
  if (snapshot.some((item) => !item.outbound))
    throw new Error(
      "A secure profile payload is unavailable; restore point was not created.",
    );
  const createdAt = Date.now();
  await saveSecret(
    `subscription.restore.${sourceId}`,
    JSON.stringify({ sourceId, createdAt, profiles: snapshot }),
  );
  const subscriptions = (await loadSubscriptions()).map((source) =>
    source.id === sourceId
      ? { ...source, lastRestorePointAt: createdAt, updatedAt: createdAt }
      : source,
  );
  await persistSubscriptions(subscriptions);
  return subscriptions;
}

async function restoreSubscriptionRestorePointImpl(sourceId: string) {
  const raw = await getSecret(`subscription.restore.${sourceId}`);
  if (!raw)
    throw new Error(
      "No local restore point is available for this subscription.",
    );
  const snapshot = JSON.parse(raw) as {
    sourceId?: string;
    profiles?: Array<{
      metadata: ServerProfile;
      outbound: Record<string, unknown> | null;
    }>;
  };
  if (
    snapshot.sourceId !== sourceId ||
    !Array.isArray(snapshot.profiles) ||
    snapshot.profiles.some((item) => !item.outbound)
  )
    throw new Error("This local restore point is invalid.");
  const existing = await loadProfiles();
  for (const profile of existing.filter(
    (profile) => profile.sourceId === sourceId,
  ))
    await deleteSecureOutbound(profile.id);
  for (const item of snapshot.profiles)
    await saveSecureOutbound(item.metadata.id, item.outbound!);
  const profiles = [
    ...existing.filter((profile) => profile.sourceId !== sourceId),
    ...snapshot.profiles.map((item) => item.metadata),
  ];
  await persistProfiles(profiles);
  return profiles;
}

/**
 * Replaces a subscription only after every incoming secret has been written.
 * This deliberately rejects an empty input so a failed/fully-invalid refresh
 * can never erase the last usable snapshot.
 */
async function replaceSubscriptionProfilesImpl(
  sourceId: string,
  imported: ImportedProfile[],
  format: SubscriptionFormat,
  result?: SubscriptionImportSummary,
) {
  imported = uniqueImportedProfiles(imported);
  if (!imported.length)
    throw new Error(
      "Subscription refresh contains no valid profiles; the last healthy snapshot was kept.",
    );
  const existing = await loadProfiles();
  const previous = existing.filter((profile) => profile.sourceId === sourceId);
  const remainder = existing.filter((profile) => profile.sourceId !== sourceId);
  const usedNames = new Set(
    remainder.map((profile) => normalizeMetadata(profile.name)),
  );
  const now = Date.now();
  const preserveDefault = previous.some((profile) => profile.isDefault);
  const previousDefault = previous.find((profile) => profile.isDefault);
  const preservedDefaultStillExists = previousDefault
    ? imported.some(
        (item) => profileIdentity(item) === profileIdentity(previousDefault),
      )
      : false;
  const previousOutbounds = new Map<string, Record<string, unknown> | null>();
  await Promise.all(
    previous.map(async (profile) =>
      previousOutbounds.set(profile.id, await getSecureOutbound(profile.id)),
    ),
  );
  const reusableByIdentity = new Map<string, ServerProfile[]>();
  for (const profile of previous)
    reusableByIdentity.set(profileIdentity(profile), [
      ...(reusableByIdentity.get(profileIdentity(profile)) ?? []),
      profile,
    ]);
  const outboundById = new Map<string, Record<string, unknown>>();
  // Several configs of one subscription can share protocol|host|port. Match
  // exact configs first (same endpoint AND same fingerprint) so the id of the
  // config the user selected never moves to a sibling config.
  const fingerprints = imported.map((item) =>
    outboundFingerprint(item.outbound),
  );
  const continuityKeys = imported.map(
    (item) =>
      `${item.protocol}|${normalizeMetadata(item.name)}|${outboundContinuityFingerprint(item.outbound)}`,
  );
  const reusableByContinuity = new Map<string, ServerProfile[]>();
  for (const profile of previous) {
    const outbound = previousOutbounds.get(profile.id);
    if (!outbound) continue;
    const key = `${profile.protocol}|${normalizeMetadata(profile.name)}|${outboundContinuityFingerprint(outbound)}`;
    reusableByContinuity.set(key, [
      ...(reusableByContinuity.get(key) ?? []),
      profile,
    ]);
  }
  const assigned: Array<ServerProfile | undefined> = imported.map(
    () => undefined,
  );
  const claimed = new Set<string>();
  const claim = (exact: boolean) =>
    imported.forEach((item, index) => {
      if (assigned[index]) return;
      const match = (reusableByIdentity.get(profileIdentity(item)) ?? []).find(
        (candidate) =>
          !claimed.has(candidate.id) &&
          (!exact || candidate.configFingerprint === fingerprints[index]),
      );
      if (!match) return;
      assigned[index] = match;
      claimed.add(match.id);
  });
  claim(true);
  claim(false);
  // Providers sometimes rotate only the endpoint address or port. If the
  // protocol, display name and non-endpoint credentials/transport are still
  // identical, reuse the old id instead of showing a false "kept locally"
  // entry beside a newly-created copy. Ambiguous matches are deliberately not
  // reused, so two similar provider entries can never be merged accidentally.
  imported.forEach((item, index) => {
    if (assigned[index]) return;
    const matches = (reusableByContinuity.get(continuityKeys[index]) ?? []).filter(
      (candidate) => !claimed.has(candidate.id),
    );
    if (matches.length !== 1) return;
    assigned[index] = matches[0];
    claimed.add(matches[0].id);
  });
  const nextProfiles: ServerProfile[] = imported.map((item, index) => {
    const reusable = assigned[index];
    const fingerprint = fingerprints[index];
    const profileName = uniqueProfileName(
      item.name || reusable?.name,
      usedNames,
    );
    const reasons: Array<"technical" | "name" | "description"> = [];
    if (
      reusable?.configFingerprint &&
      reusable.configFingerprint !== fingerprint
    )
      reasons.push("technical");
    if (
      reusable &&
      normalizeMetadata(reusable.name) !== normalizeMetadata(item.name)
    )
      reasons.push("name");
    if (
      reusable &&
      normalizeMetadata(reusable.description) !==
        normalizeMetadata(item.description)
    )
      reasons.push("description");
    const changeState = !reusable
      ? ("new" as const)
      : reasons.length
        ? ("updated" as const)
        : undefined;
    const profile: ServerProfile = {
      id: reusable?.id ?? newId(),
      name: profileName,
      ...(item.description ? { description: item.description } : {}),
      protocol: item.protocol,
      host: item.host,
      port: item.port,
      createdAt: reusable?.createdAt ?? now + index,
      updatedAt: now,
      configFingerprint: fingerprint,
      metadataFingerprint: metadataFingerprint(item),
      changeState,
      ...(reasons.length ? { changeReasons: reasons } : {}),
      changeDetectedAt: changeState ? now : undefined,
      refreshStatus: "active",
      refreshStatusAt: now,
      sourceId,
      isDefault:
        Boolean(reusable?.isDefault) ||
        (preserveDefault && !preservedDefaultStillExists && index === 0) ||
        (!remainder.length && index === 0),
      kind: item.kind ?? reusable?.kind ?? "xray",
      ...(item.networkPolicy
        ? { networkPolicy: item.networkPolicy }
        : reusable?.networkPolicy
          ? { networkPolicy: reusable.networkPolicy }
          : {}),
      ...(reusable?.fallbackProfileIds
        ? { fallbackProfileIds: reusable.fallbackProfileIds }
        : {}),
      ...(reusable?.lastPing !== undefined
        ? {
            lastPing: reusable.lastPing,
            lastPingStatus: reusable.lastPingStatus,
            lastPingError: reusable.lastPingError,
            lastTestedAt: reusable.lastTestedAt,
            testHistory: reusable.testHistory,
          }
        : {}),
    };
    outboundById.set(profile.id, item.outbound);
    return profile;
  });
  // Providers can temporarily return an incomplete list because of rate limits,
  // CDN/cache failures, or a partial rollout. A supported local profile must not
  // disappear merely because it was absent from one response. Keep its encrypted
  // payload and label the reason so the user can distinguish it from an active
  // entry and decide later whether to remove it manually.
  const importedHasDefault = nextProfiles.some((profile) => profile.isDefault);
  const retainedMissing = previous
    .filter((profile) => !claimed.has(profile.id))
    .map((profile) => ({
      ...profile,
      updatedAt: now,
      refreshStatus: "missing-from-latest" as const,
      refreshStatusAt: now,
      isDefault: importedHasDefault ? false : profile.isDefault,
    }));
  const orderedNextProfiles = sortProfilesNewestFirst([
    ...nextProfiles,
    ...retainedMissing,
  ]);
  const normalizedRemainder = orderedNextProfiles.some(
    (profile) => profile.isDefault,
  )
    ? remainder.map((profile) => ({ ...profile, isDefault: false }))
    : remainder;
  const nextIds = new Set(orderedNextProfiles.map((profile) => profile.id));
  if ([...previousOutbounds.values()].some((outbound) => outbound === null)) {
    throw new Error(
      "A secure payload in the existing subscription snapshot is unavailable; refresh was not applied.",
    );
  }
  for (const profile of retainedMissing) {
    const outbound = previousOutbounds.get(profile.id);
    if (outbound) outboundById.set(profile.id, outbound);
  }

  try {
    // Stage every outgoing secret first. Metadata remains untouched until the
    // complete incoming set can be recovered from secure storage.
    await runInBatches(orderedNextProfiles, async (profile) => {
      const outbound = outboundById.get(profile.id);
      if (!outbound)
        throw new Error("An imported profile is missing its secure payload.");
      await saveSecureOutbound(profile.id, outbound);
    });
  } catch (error) {
    // Roll back staged writes, including IDs reused by the prior snapshot.
    await Promise.all(
      orderedNextProfiles
        .map(async (profile) => {
          const old = previousOutbounds.get(profile.id);
          if (old) await saveSecureOutbound(profile.id, old);
          else await deleteSecureOutbound(profile.id);
        })
        .map((task) => task.catch(() => undefined)),
    );
    throw error;
  }

  const profiles = [...normalizedRemainder, ...orderedNextProfiles];
  try {
    await persistProfiles(profiles);
  } catch (error) {
    await Promise.all(
      orderedNextProfiles
        .map(async (profile) => {
          const old = previousOutbounds.get(profile.id);
          if (old) await saveSecureOutbound(profile.id, old);
          else await deleteSecureOutbound(profile.id);
        })
        .map((task) => task.catch(() => undefined)),
    );
    throw error;
  }

  // Metadata is committed only after the secure payloads and profile list are
  // durable. Best-effort stale-secret cleanup cannot invalidate the snapshot.
  await Promise.all(
    previous
      .filter((profile) => !nextIds.has(profile.id))
      .map((profile) =>
        deleteSecureOutbound(profile.id).catch(() => undefined),
      ),
  );
  const subscriptions = (await loadSubscriptions()).map((source) =>
    source.id === sourceId
      ? {
          ...source,
          profileCount: orderedNextProfiles.length,
          lastFormat: format,
          ...(result ? { lastImportResult: result } : {}),
          lastError: undefined,
          updatedAt: now,
        }
      : source,
  );
  await persistSubscriptions(subscriptions);
  return { profiles, subscriptions };
}

async function setSubscriptionProfileCountImpl(
  sourceId: string,
  profileCount: number,
) {
  const subscriptions = (await loadSubscriptions()).map((source) =>
    source.id === sourceId
      ? { ...source, profileCount, updatedAt: Date.now() }
      : source,
  );
  await persistSubscriptions(subscriptions);
  return subscriptions;
}

async function setSubscriptionQuotaImpl(
  sourceId: string,
  quota: SubscriptionQuota | undefined,
) {
  const subscriptions = (await loadSubscriptions()).map((source) =>
    source.id === sourceId
      ? { ...source, quota, updatedAt: Date.now() }
      : source,
  );
  await persistSubscriptions(subscriptions);
  return subscriptions;
}

async function recordSubscriptionFailureImpl(
  sourceId: string,
  error: string,
) {
  const subscriptions = (await loadSubscriptions()).map((source) =>
    source.id === sourceId
      ? { ...source, lastError: error, updatedAt: Date.now() }
      : source,
  );
  await persistSubscriptions(subscriptions);
  return subscriptions;
}

async function deleteSubscriptionImpl(sourceId: string) {
  const profiles = await loadProfiles();
  const removed = profiles.filter((profile) => profile.sourceId === sourceId);
  const remaining = profiles.filter((profile) => profile.sourceId !== sourceId);
  if (remaining.length && !remaining.some((profile) => profile.isDefault))
    remaining[0] = { ...remaining[0], isDefault: true };
  for (const profile of removed) await deleteSecureOutbound(profile.id);
  await deleteSecret(`subscription.${sourceId}`);
  await persistProfiles(remaining);
  const subscriptions = (await loadSubscriptions()).filter(
    (source) => source.id !== sourceId,
  );
  await persistSubscriptions(subscriptions);
  return { profiles: remaining, subscriptions };
}

export async function loadSettings(): Promise<VpnSettings> {
  const value = await AsyncStorage.getItem(SETTINGS_KEY);
  if (!value) return DEFAULT_SETTINGS;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      return DEFAULT_SETTINGS;
    const saved = parsed as Partial<VpnSettings>;
    const next = normalizePersistedSettings(saved);
    if (needsSettingsMigration(saved, next)) {
      await persistSettings(next);
    }
    return next;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function persistSettings(settings: VpnSettings) {
  await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export async function getSecureOutbound(
  id: string,
): Promise<Record<string, unknown> | null> {
  const raw = await getSecret(id);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

const HOTSPOT_GATEWAY_PASSWORD_KEY = "hotspot.gateway.password";

export async function getHotspotGatewayPassword(): Promise<string | null> {
  if (Platform.OS !== "android") return null;
  return BaryoVpnNative.getSecretAsync(HOTSPOT_GATEWAY_PASSWORD_KEY);
}

export async function saveHotspotGatewayPassword(password: string): Promise<void> {
  if (Platform.OS !== "android")
    throw new Error("Hotspot Gateway passwords require Android Keystore.");
  if (!password) throw new Error("Gateway password cannot be empty.");
  await BaryoVpnNative.saveSecretAsync(HOTSPOT_GATEWAY_PASSWORD_KEY, password);
}

export async function deleteHotspotGatewayPassword(): Promise<void> {
  if (Platform.OS !== "android") return;
  await BaryoVpnNative.deleteSecretAsync(HOTSPOT_GATEWAY_PASSWORD_KEY);
}

async function saveSecureOutbound(
  id: string,
  outbound: Record<string, unknown>,
) {
  await saveSecret(id, JSON.stringify(outbound));
}

async function deleteSecureOutbound(id: string) {
  await deleteSecret(id);
}

async function getSecret(id: string) {
  return Platform.OS === "android"
    ? await BaryoVpnNative.getSecretAsync(id)
    : await AsyncStorage.getItem(WEB_SECRET_PREFIX + id);
}

async function saveSecret(id: string, value: string) {
  if (Platform.OS === "android")
    await BaryoVpnNative.saveSecretAsync(id, value);
  else await AsyncStorage.setItem(WEB_SECRET_PREFIX + id, value);
}

async function deleteSecret(id: string) {
  if (Platform.OS === "android") await BaryoVpnNative.deleteSecretAsync(id);
  else await AsyncStorage.removeItem(WEB_SECRET_PREFIX + id);
}


export const recordProtectedUsage = (...args: Parameters<typeof recordProtectedUsageImpl>): ReturnType<typeof recordProtectedUsageImpl> => enqueueMutation(() => recordProtectedUsageImpl(...args));
export const persistSelectedProfileId = (...args: Parameters<typeof persistSelectedProfileIdImpl>): ReturnType<typeof persistSelectedProfileIdImpl> => enqueueMutation(() => persistSelectedProfileIdImpl(...args));
export const saveImportedProfiles = (...args: Parameters<typeof saveImportedProfilesImpl>): ReturnType<typeof saveImportedProfilesImpl> => enqueueMutation(() => saveImportedProfilesImpl(...args));
export const saveImportedProfile = (...args: Parameters<typeof saveImportedProfileImpl>): ReturnType<typeof saveImportedProfileImpl> => enqueueMutation(() => saveImportedProfileImpl(...args));
export const markProfileSeen = (...args: Parameters<typeof markProfileSeenImpl>): ReturnType<typeof markProfileSeenImpl> => enqueueMutation(() => markProfileSeenImpl(...args));
export const renameProfile = (...args: Parameters<typeof renameProfileImpl>): ReturnType<typeof renameProfileImpl> => enqueueMutation(() => renameProfileImpl(...args));
export const updateProfileNetworkPolicy = (...args: Parameters<typeof updateProfileNetworkPolicyImpl>): ReturnType<typeof updateProfileNetworkPolicyImpl> => enqueueMutation(() => updateProfileNetworkPolicyImpl(...args));
export const updateProfileEndpoint = (...args: Parameters<typeof updateProfileEndpointImpl>): ReturnType<typeof updateProfileEndpointImpl> => enqueueMutation(() => updateProfileEndpointImpl(...args));
export const updateProfileTransport = (...args: Parameters<typeof updateProfileTransportImpl>): ReturnType<typeof updateProfileTransportImpl> => enqueueMutation(() => updateProfileTransportImpl(...args));
export const updateProfileFallbackChain = (...args: Parameters<typeof updateProfileFallbackChainImpl>): ReturnType<typeof updateProfileFallbackChainImpl> => enqueueMutation(() => updateProfileFallbackChainImpl(...args));
export const setDefaultProfile = (...args: Parameters<typeof setDefaultProfileImpl>): ReturnType<typeof setDefaultProfileImpl> => enqueueMutation(() => setDefaultProfileImpl(...args));
export const deleteProfile = (...args: Parameters<typeof deleteProfileImpl>): ReturnType<typeof deleteProfileImpl> => enqueueMutation(() => deleteProfileImpl(...args));
export const deleteProfiles = (...args: Parameters<typeof deleteProfilesImpl>): ReturnType<typeof deleteProfilesImpl> => enqueueMutation(() => deleteProfilesImpl(...args));
export const updateProfileTest = (...args: Parameters<typeof updateProfileTestImpl>): ReturnType<typeof updateProfileTestImpl> => enqueueMutation(() => updateProfileTestImpl(...args));
export const createSubscription = (...args: Parameters<typeof createSubscriptionImpl>): ReturnType<typeof createSubscriptionImpl> => enqueueMutation(() => createSubscriptionImpl(...args));
export const renameSubscription = (...args: Parameters<typeof renameSubscriptionImpl>): ReturnType<typeof renameSubscriptionImpl> => enqueueMutation(() => renameSubscriptionImpl(...args));
export const updateSubscription = (...args: Parameters<typeof updateSubscriptionImpl>): ReturnType<typeof updateSubscriptionImpl> => enqueueMutation(() => updateSubscriptionImpl(...args));
export const updateSubscriptionPolicy = (...args: Parameters<typeof updateSubscriptionPolicyImpl>): ReturnType<typeof updateSubscriptionPolicyImpl> => enqueueMutation(() => updateSubscriptionPolicyImpl(...args));
export const createSubscriptionRestorePoint = (...args: Parameters<typeof createSubscriptionRestorePointImpl>): ReturnType<typeof createSubscriptionRestorePointImpl> => enqueueMutation(() => createSubscriptionRestorePointImpl(...args));
export const restoreSubscriptionRestorePoint = (...args: Parameters<typeof restoreSubscriptionRestorePointImpl>): ReturnType<typeof restoreSubscriptionRestorePointImpl> => enqueueMutation(() => restoreSubscriptionRestorePointImpl(...args));
export const replaceSubscriptionProfiles = (...args: Parameters<typeof replaceSubscriptionProfilesImpl>): ReturnType<typeof replaceSubscriptionProfilesImpl> => enqueueMutation(() => replaceSubscriptionProfilesImpl(...args));
export const setSubscriptionProfileCount = (...args: Parameters<typeof setSubscriptionProfileCountImpl>): ReturnType<typeof setSubscriptionProfileCountImpl> => enqueueMutation(() => setSubscriptionProfileCountImpl(...args));
export const setSubscriptionQuota = (...args: Parameters<typeof setSubscriptionQuotaImpl>): ReturnType<typeof setSubscriptionQuotaImpl> => enqueueMutation(() => setSubscriptionQuotaImpl(...args));
export const recordSubscriptionFailure = (...args: Parameters<typeof recordSubscriptionFailureImpl>): ReturnType<typeof recordSubscriptionFailureImpl> => enqueueMutation(() => recordSubscriptionFailureImpl(...args));
export const deleteSubscription = (...args: Parameters<typeof deleteSubscriptionImpl>): ReturnType<typeof deleteSubscriptionImpl> => enqueueMutation(() => deleteSubscriptionImpl(...args));
