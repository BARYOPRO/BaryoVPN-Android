import type { AppRoutingMode } from "./types";
import type { InstalledApp } from "./types";

export function normalizeAppPackages(packages: string[] | undefined): string[] {
  return [
    ...new Set(
      (packages ?? []).map((packageName) => packageName.trim()).filter(Boolean),
    ),
  ];
}

export type InstalledAppFilter = "all" | "user" | "system";
export type IndexedInstalledApp = InstalledApp & { searchKey: string };
export type InstalledAppFilterResult = {
  items: IndexedInstalledApp[];
  selectedCount: number;
};

/** Prepare stable search keys and alphabetical order once when the native list arrives. */
export function indexInstalledApps(
  apps: readonly InstalledApp[],
): IndexedInstalledApp[] {
  return apps
    .map((app) => ({
      ...app,
      searchKey: `${app.label} ${app.packageName}`.toLowerCase(),
    }))
    .sort((left, right) => left.label.localeCompare(right.label));
}

/** Filter in one pass while preserving alphabetical order and selected-first grouping. */
export function filterInstalledApps(
  apps: readonly IndexedInstalledApp[],
  filter: InstalledAppFilter,
  query: string,
  selectedPackages: ReadonlySet<string>,
): InstalledAppFilterResult {
  const normalizedQuery = query.trim().toLowerCase();
  const selected: IndexedInstalledApp[] = [];
  const unselected: IndexedInstalledApp[] = [];

  for (const app of apps) {
    if (filter === "system" && !app.isSystem) continue;
    if (filter === "user" && app.isSystem) continue;
    if (normalizedQuery && !app.searchKey.includes(normalizedQuery)) continue;

    (selectedPackages.has(app.packageName) ? selected : unselected).push(app);
  }

  return {
    selectedCount: selected.length,
    items: selected.concat(unselected),
  };
}

export function validateAppRouting(
  mode: AppRoutingMode,
  packages: string[],
): void {
  if (mode === "allowlist" && packages.length === 0) {
    throw new Error(
      "Select at least one installed app for Only selected apps mode.",
    );
  }
}

export function appRoutingDescription(
  mode: AppRoutingMode,
  packageCount: number,
): string {
  if (mode === "all") return "All apps use the Android VPN tunnel.";
  if (mode === "allowlist")
    return `${packageCount} selected app${packageCount === 1 ? "" : "s"} use the tunnel; all other apps use the normal network.`;
  return `${packageCount} excluded app${packageCount === 1 ? "" : "s"} use the normal network; all other apps use the tunnel.`;
}
