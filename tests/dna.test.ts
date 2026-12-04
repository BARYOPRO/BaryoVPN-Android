import { describe, expect, it } from "vitest";

import {
  DNA_SCHEMA_VERSION,
  EMPTY_DNA_COLLECTION,
  duplicateDna,
  makeDnaProfile,
  mergeImportedDna,
  normalizeDnaCollection,
  parseDnaBackup,
  removeDna,
  setActiveDna,
  snapshotDnaSettings,
  upsertDna,
  type DnaProfile,
} from "../lib/vpn/dna";
import { DEFAULT_SETTINGS, type VpnSettings } from "../lib/vpn/types";

const baseProfile = (patch: Partial<DnaProfile> = {}): DnaProfile => ({
  id: "dna-test-1",
  schemaVersion: DNA_SCHEMA_VERSION,
  name: "Gaming DNA",
  description: "A local preset",
  icon: "sports-esports",
  profileId: "profile-local-1",
  settings: snapshotDnaSettings(DEFAULT_SETTINGS),
  createdAt: 100,
  updatedAt: 100,
  ...patch,
});

describe("Baryo DNA model", () => {
  it("snapshots only explicitly supported, non-secret settings", () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      dnsServer: "sensitive.example",
      dohUrl: "https://private.example/dns-query",
      appPackages: ["com.example.app"],
    } satisfies VpnSettings;
    const snapshot = snapshotDnaSettings(settings);
    expect(snapshot.appPackages).toEqual(["com.example.app"]);
    expect(snapshot).not.toHaveProperty("dnsServer");
    expect(snapshot).not.toHaveProperty("dohUrl");
    expect(snapshot).not.toHaveProperty("password");
  });

  it("migrates a legacy collection to schema 1 and drops duplicate IDs", () => {
    const first = baseProfile();
    const second = baseProfile({ name: "Work DNA" });
    const migrated = normalizeDnaCollection({
      profiles: [first, second],
      activeId: first.id,
    });
    expect(migrated.schemaVersion).toBe(1);
    expect(migrated.dna).toHaveLength(1);
    expect(migrated.activeId).toBe(first.id);
  });

  it("clears an active ID that does not resolve to a saved DNA", () => {
    expect(
      normalizeDnaCollection({ schemaVersion: 1, dna: [], activeId: "missing" })
        .activeId,
    ).toBeNull();
    expect(normalizeDnaCollection(null)).toEqual(EMPTY_DNA_COLLECTION);
  });

  it("rejects data written by a future schema", () => {
    expect(() => normalizeDnaCollection({ schemaVersion: 2, dna: [] })).toThrow(
      /newer Baryo version/i,
    );
  });

  it("sanitizes icon, package list and clamps MTU to the supported range", () => {
    const input = baseProfile({
      icon: "not-an-icon" as DnaProfile["icon"],
      settings: {
        ...snapshotDnaSettings(DEFAULT_SETTINGS),
        mtu: 9000,
        appPackages: ["com.good.app", "bad package", "com.good.app"],
      },
    });
    const [clean] = parseDnaBackup({
      format: "baryo-dna-backup",
      dnaSchemaVersion: 1,
      dnas: [input],
    });
    expect(clean.icon).toBe("tune");
    expect(clean.settings.mtu).toBe(1500);
    expect(clean.settings.appPackages).toEqual(["com.good.app"]);
  });

  it("migrates v0 backups and rejects unsupported/corrupt payloads", () => {
    const old = baseProfile();
    expect(
      parseDnaBackup({ format: "baryo-dna-backup", profiles: [old] }),
    ).toHaveLength(1);
    expect(() =>
      parseDnaBackup({ format: "other", dnaSchemaVersion: 1, dnas: [old] }),
    ).toThrow(/not a supported/i);
    expect(() =>
      parseDnaBackup({
        format: "baryo-dna-backup",
        dnaSchemaVersion: 1,
        dnas: [{ id: "x" }],
      }),
    ).toThrow(/invalid profile/i);
    expect(() =>
      parseDnaBackup({
        format: "baryo-dna-backup",
        dnaSchemaVersion: 99,
        dnas: [old],
      }),
    ).toThrow(/version is not supported/i);
  });

  it("rejects duplicate IDs and oversized profile counts in backup data", () => {
    const profile = baseProfile();
    expect(() =>
      parseDnaBackup({
        format: "baryo-dna-backup",
        dnaSchemaVersion: 1,
        dnas: [profile, profile],
      }),
    ).toThrow(/duplicate profile IDs/i);
    expect(() =>
      parseDnaBackup({
        format: "baryo-dna-backup",
        dnaSchemaVersion: 1,
        dnas: Array.from({ length: 51 }, (_, index) =>
          baseProfile({ id: `dna-${index}` }),
        ),
      }),
    ).toThrow(/between 1 and 50/i);
  });

  it("does not duplicate imported names and clears profile references absent on this device", () => {
    const existing = baseProfile();
    const incoming = [
      baseProfile({
        id: "dna-new",
        name: "New Mode",
        profileId: "profile-not-here",
      }),
      baseProfile({ id: "dna-copy", name: "Gaming DNA" }),
    ];
    const result = mergeImportedDna(
      { schemaVersion: 1, dna: [existing], activeId: existing.id },
      incoming,
      new Set(["profile-local-1"]),
    );
    expect(result.imported).toBe(1);
    expect(result.skipped).toBe(1);
    expect(result.collection.activeId).toBe(existing.id);
    expect(result.collection.dna[1].profileId).toBeNull();
  });

  it("creates a personal DNA without copying profile credentials", () => {
    const dna = makeDnaProfile(
      "My DNA",
      DEFAULT_SETTINGS,
      "profile-1",
      "tune",
      "local",
    );
    expect(dna.name).toBe("My DNA");
    expect(dna.profileId).toBe("profile-1");
    expect(dna.settings).not.toHaveProperty("outbound");
    expect(dna.settings).not.toHaveProperty("secret");
  });

  it("supports edit, duplicate, activate, deactivate and delete transitions", () => {
    const first = baseProfile();
    const initial = { schemaVersion: 1 as const, dna: [first], activeId: null };
    const edited = upsertDna(initial, { ...first, name: "Focused Work" });
    expect(edited.dna[0].name).toBe("Focused Work");

    const duplicated = duplicateDna(edited, edited.dna[0], 200);
    expect(duplicated.dna).toHaveLength(2);
    expect(duplicated.dna[1].name).toBe("Focused Work Copy");

    const active = setActiveDna(duplicated, duplicated.dna[1].id);
    expect(active.activeId).toBe(duplicated.dna[1].id);
    const inactive = setActiveDna(active, null);
    expect(inactive.activeId).toBeNull();

    const deleted = removeDna(active, duplicated.dna[1].id);
    expect(deleted.dna).toHaveLength(1);
    expect(deleted.activeId).toBeNull();
    expect(() => setActiveDna(deleted, "missing")).toThrow(/no longer exists/i);
  });

  it("bounds large DNA collections to 50 records", () => {
    const input = Array.from({ length: 1000 }, (_, index) =>
      baseProfile({ id: `dna-${index}`, name: `Mode ${index}` }),
    );
    const normalized = normalizeDnaCollection({ schemaVersion: 1, dna: input });
    expect(normalized.dna).toHaveLength(50);
    expect(normalized.dna[49].name).toBe("Mode 49");
  });
});
