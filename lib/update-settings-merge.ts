export type SettingsRecord = Record<string, unknown>;

function isRecord(value: unknown): value is SettingsRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Merge persisted settings with patches made before AsyncStorage finished
 * loading. Pending patches intentionally win over persisted values because
 * they represent the user's latest interaction.
 */
export function mergeSettings<T extends SettingsRecord>(
  defaults: T,
  persisted: unknown,
  pendingPatches: readonly Partial<T>[] = [],
): T {
  const stored = isRecord(persisted) ? persisted : {};
  const pending = pendingPatches.reduce<Record<string, unknown>>(
    (result, patch) => Object.assign(result, patch),
    {},
  );
  return { ...defaults, ...stored, ...pending } as T;
}
