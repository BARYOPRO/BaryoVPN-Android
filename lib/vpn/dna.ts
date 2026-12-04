import { DEFAULT_SETTINGS, type VpnSettings } from "./types";

export const DNA_SCHEMA_VERSION = 1;
export const MAX_DNA_PROFILES = 50;

export const DNA_ICONS = [
  "sports-esports",
  "work-outline",
  "flight-takeoff",
  "nightlight-round",
  "play-circle-outline",
  "tune",
] as const;

export type DnaIcon = (typeof DNA_ICONS)[number];
export type DnaSettings = Pick<
  VpnSettings,
  | "connectionPreset"
  | "dnsMode"
  | "appRoutingMode"
  | "appPackages"
  | "killSwitch"
  | "autoReconnect"
  | "ipv6"
  | "mtu"
> & { batterySaverMode: boolean };

export type DnaProfile = {
  id: string;
  schemaVersion: typeof DNA_SCHEMA_VERSION;
  name: string;
  description: string;
  icon: DnaIcon;
  profileId: string | null;
  settings: DnaSettings;
  createdAt: number;
  updatedAt: number;
};

export type DnaCollection = {
  schemaVersion: typeof DNA_SCHEMA_VERSION;
  dna: DnaProfile[];
  activeId: string | null;
};

export const EMPTY_DNA_COLLECTION: DnaCollection = {
  schemaVersion: DNA_SCHEMA_VERSION,
  dna: [],
  activeId: null,
};

export const DNA_TEMPLATES = [
  {
    name: "Gaming DNA",
    description: "A performance-first starting point for interactive sessions.",
    icon: "sports-esports",
    overrides: { connectionPreset: "performance", batterySaverMode: false },
  },
  {
    name: "Work DNA",
    description: "A balanced starting point for focused daily work.",
    icon: "work-outline",
    overrides: { connectionPreset: "balanced", autoReconnect: true },
  },
  {
    name: "Travel DNA",
    description: "A compatibility-first setup for changing networks.",
    icon: "flight-takeoff",
    overrides: { connectionPreset: "compatibility", autoReconnect: true },
  },
  {
    name: "Night DNA",
    description: "A quieter setup with battery-saving behavior enabled.",
    icon: "nightlight-round",
    overrides: { batterySaverMode: true },
  },
  {
    name: "Streaming DNA",
    description: "A performance-oriented starting point for media playback.",
    icon: "play-circle-outline",
    overrides: { connectionPreset: "performance", batterySaverMode: false },
  },
  {
    name: "My DNA",
    description: "A personal snapshot of the settings you choose.",
    icon: "tune",
    overrides: {},
  },
] as const;

const CONNECTION_PRESETS = [
  "compatibility",
  "balanced",
  "performance",
] as const;
const DNS_MODES = ["custom", "doh", "dot", "system"] as const;
const ROUTING_MODES = ["all", "allowlist", "denylist"] as const;
const PACKAGE_RE = /^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function cleanText(value: unknown, max: number, fallback = "") {
  return typeof value === "string" ? value.trim().slice(0, max) : fallback;
}

function isDnaIcon(value: unknown): value is DnaIcon {
  return (
    typeof value === "string" &&
    (DNA_ICONS as readonly string[]).includes(value)
  );
}

export function snapshotDnaSettings(settings: VpnSettings): DnaSettings {
  return {
    connectionPreset: settings.connectionPreset,
    dnsMode: settings.dnsMode,
    appRoutingMode: settings.appRoutingMode,
    appPackages: [...settings.appPackages],
    killSwitch: settings.killSwitch,
    autoReconnect: settings.autoReconnect,
    batterySaverMode: settings.batterySaverMode !== false,
    ipv6: settings.ipv6,
    mtu: settings.mtu,
  };
}

function cleanSettings(value: unknown): DnaSettings {
  const source = isRecord(value) ? value : {};
  const rawPackages = Array.isArray(source.appPackages)
    ? source.appPackages
    : [];
  const appPackages = [
    ...new Set(
      rawPackages
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter((item) => PACKAGE_RE.test(item)),
    ),
  ].slice(0, 500);
  const mtuValue = Number(source.mtu);
  const mtu = Number.isInteger(mtuValue)
    ? Math.max(1280, Math.min(1500, mtuValue))
    : DEFAULT_SETTINGS.mtu;

  return {
    connectionPreset: CONNECTION_PRESETS.includes(
      source.connectionPreset as (typeof CONNECTION_PRESETS)[number],
    )
      ? (source.connectionPreset as DnaSettings["connectionPreset"])
      : DEFAULT_SETTINGS.connectionPreset,
    dnsMode: DNS_MODES.includes(source.dnsMode as (typeof DNS_MODES)[number])
      ? (source.dnsMode as DnaSettings["dnsMode"])
      : DEFAULT_SETTINGS.dnsMode,
    appRoutingMode: ROUTING_MODES.includes(
      source.appRoutingMode as (typeof ROUTING_MODES)[number],
    )
      ? (source.appRoutingMode as DnaSettings["appRoutingMode"])
      : DEFAULT_SETTINGS.appRoutingMode,
    appPackages,
    killSwitch: source.killSwitch === true,
    autoReconnect: source.autoReconnect !== false,
    batterySaverMode: source.batterySaverMode !== false,
    ipv6: source.ipv6 !== false,
    mtu,
  };
}

function parseProfile(value: unknown, strict: boolean): DnaProfile | null {
  if (!isRecord(value)) return null;
  const name = cleanText(value.name, 36);
  const id = cleanText(value.id, 96);
  if (!name || !id) return null;
  const createdAt = Number(value.createdAt);
  const updatedAt = Number(value.updatedAt);
  if (strict && (!Number.isFinite(createdAt) || !Number.isFinite(updatedAt)))
    return null;
  const rawProfileId = value.profileId;
  const profileId =
    typeof rawProfileId === "string" && rawProfileId.length <= 160
      ? rawProfileId
      : null;
  return {
    id,
    schemaVersion: DNA_SCHEMA_VERSION,
    name,
    description: cleanText(value.description, 180),
    icon: isDnaIcon(value.icon) ? value.icon : "tune",
    profileId,
    settings: cleanSettings(value.settings),
    createdAt:
      Number.isFinite(createdAt) && createdAt > 0 ? createdAt : Date.now(),
    updatedAt:
      Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : Date.now(),
  };
}

/** Reads the local collection and migrates older collection shapes to schema 1. */
export function normalizeDnaCollection(input: unknown): DnaCollection {
  if (!isRecord(input)) return EMPTY_DNA_COLLECTION;
  const sourceVersion = Number(
    input.dnaSchemaVersion ?? input.schemaVersion ?? 0,
  );
  if (sourceVersion > DNA_SCHEMA_VERSION)
    throw new Error("This DNA data was created by a newer Baryo version.");
  const rawProfiles = Array.isArray(input.dna)
    ? input.dna
    : Array.isArray(input.profiles)
      ? input.profiles
      : [];
  const seenIds = new Set<string>();
  const dna: DnaProfile[] = [];
  for (const raw of rawProfiles) {
    const entry = parseProfile(raw, false);
    if (!entry || seenIds.has(entry.id)) continue;
    seenIds.add(entry.id);
    dna.push(entry);
    if (dna.length >= MAX_DNA_PROFILES) break;
  }
  const active =
    typeof input.activeId === "string" &&
    dna.some((entry) => entry.id === input.activeId)
      ? input.activeId
      : null;
  return { schemaVersion: DNA_SCHEMA_VERSION, dna, activeId: active };
}

/** Parses and validates an encrypted DNA payload after decryption. */
export function parseDnaBackup(input: unknown): DnaProfile[] {
  if (!isRecord(input) || input.format !== "baryo-dna-backup")
    throw new Error("This is not a supported Baryo DNA backup.");
  const version = Number(input.dnaSchemaVersion ?? 0);
  if (!Number.isInteger(version) || version < 0 || version > DNA_SCHEMA_VERSION)
    throw new Error("This DNA backup version is not supported by this app.");
  const rawProfiles = Array.isArray(input.dnas)
    ? input.dnas
    : version === 0 && Array.isArray(input.profiles)
      ? input.profiles
      : null;
  if (
    !rawProfiles ||
    rawProfiles.length < 1 ||
    rawProfiles.length > MAX_DNA_PROFILES
  )
    throw new Error(
      `The backup must contain between 1 and ${MAX_DNA_PROFILES} DNA profiles.`,
    );
  const dna: DnaProfile[] = [];
  const seen = new Set<string>();
  for (const raw of rawProfiles) {
    const parsed = parseProfile(raw, true);
    if (!parsed) throw new Error("The DNA backup contains an invalid profile.");
    if (seen.has(parsed.id))
      throw new Error("The DNA backup contains duplicate profile IDs.");
    seen.add(parsed.id);
    dna.push(parsed);
  }
  return dna;
}

export function mergeImportedDna(
  current: DnaCollection,
  incoming: DnaProfile[],
  availableProfileIds: ReadonlySet<string>,
): { collection: DnaCollection; imported: number; skipped: number } {
  const next = [...current.dna];
  const names = new Set(
    next.map((item) => item.name.trim().toLocaleLowerCase()),
  );
  const ids = new Set(next.map((item) => item.id));
  let imported = 0;
  let skipped = 0;
  for (const item of incoming) {
    if (next.length >= MAX_DNA_PROFILES) {
      skipped += 1;
      continue;
    }
    const key = item.name.trim().toLocaleLowerCase();
    if (!key || names.has(key)) {
      skipped += 1;
      continue;
    }
    const id = ids.has(item.id)
      ? `dna-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      : item.id;
    next.push({
      ...item,
      id,
      profileId:
        item.profileId && availableProfileIds.has(item.profileId)
          ? item.profileId
          : null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    names.add(key);
    ids.add(id);
    imported += 1;
  }
  return {
    collection: {
      schemaVersion: DNA_SCHEMA_VERSION,
      dna: next.slice(0, MAX_DNA_PROFILES),
      activeId: current.activeId,
    },
    imported,
    skipped,
  };
}

export function upsertDna(
  current: DnaCollection,
  profile: DnaProfile,
): DnaCollection {
  const name = profile.name.trim();
  if (name.length < 2)
    throw new Error("A DNA name must contain at least two characters.");
  if (
    current.dna.some(
      (item) =>
        item.id !== profile.id &&
        item.name.trim().toLocaleLowerCase() === name.toLocaleLowerCase(),
    )
  )
    throw new Error("A DNA with this name already exists.");
  const exists = current.dna.some((item) => item.id === profile.id);
  if (!exists && current.dna.length >= MAX_DNA_PROFILES)
    throw new Error(`You can save up to ${MAX_DNA_PROFILES} DNA profiles.`);
  const saved = { ...profile, name: name.slice(0, 36), updatedAt: Date.now() };
  return {
    ...current,
    dna: exists
      ? current.dna.map((item) => (item.id === profile.id ? saved : item))
      : [...current.dna, saved],
  };
}

export function duplicateDna(
  current: DnaCollection,
  profile: DnaProfile,
  now = Date.now(),
): DnaCollection {
  if (current.dna.length >= MAX_DNA_PROFILES)
    throw new Error(`You can save up to ${MAX_DNA_PROFILES} DNA profiles.`);
  const base = `${profile.name} Copy`.slice(0, 36);
  const usedNames = new Set(
    current.dna.map((item) => item.name.toLocaleLowerCase()),
  );
  let name = base;
  let suffix = 2;
  while (usedNames.has(name.toLocaleLowerCase())) {
    const ending = ` ${suffix++}`;
    name = `${base.slice(0, 36 - ending.length)}${ending}`;
  }
  const copy: DnaProfile = {
    ...profile,
    id: `dna-${now}-${Math.random().toString(36).slice(2, 8)}`,
    name,
    settings: {
      ...profile.settings,
      appPackages: [...profile.settings.appPackages],
    },
    createdAt: now,
    updatedAt: now,
  };
  return { ...current, dna: [...current.dna, copy] };
}

export function removeDna(current: DnaCollection, id: string): DnaCollection {
  return {
    ...current,
    dna: current.dna.filter((item) => item.id !== id),
    activeId: current.activeId === id ? null : current.activeId,
  };
}

export function setActiveDna(
  current: DnaCollection,
  id: string | null,
): DnaCollection {
  if (id !== null && !current.dna.some((item) => item.id === id))
    throw new Error("This DNA profile no longer exists.");
  return { ...current, activeId: id };
}

export function makeDnaProfile(
  name: string,
  settings: VpnSettings,
  profileId: string | null,
  icon: DnaIcon = "tune",
  description = "",
  overrides: Partial<DnaSettings> = {},
  now = Date.now(),
): DnaProfile {
  return {
    id: `dna-${now}-${Math.random().toString(36).slice(2, 8)}`,
    schemaVersion: DNA_SCHEMA_VERSION,
    name: cleanText(name, 36, "My DNA") || "My DNA",
    description: cleanText(description, 180),
    icon,
    profileId,
    settings: { ...snapshotDnaSettings(settings), ...overrides },
    createdAt: now,
    updatedAt: now,
  };
}
