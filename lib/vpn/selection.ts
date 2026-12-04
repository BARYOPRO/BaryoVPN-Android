import type { ServerProfile } from './types';

/**
 * Keeps the user's explicit choice when it remains available. A default or the
 * first profile is used only if the saved choice was deleted or replaced.
 */
export function resolveSelectedProfileId(profiles: ServerProfile[], storedId: string | null): string | null {
  if (storedId && profiles.some((profile) => profile.id === storedId)) return storedId;
  return profiles.find((profile) => profile.isDefault)?.id ?? profiles[0]?.id ?? null;
}

/** Builds the indexes used by screens that render large profile libraries. */
export function indexProfiles(profiles: ServerProfile[]) {
  const byId = new Map<string, ServerProfile>();
  const bySource = new Map<string, ServerProfile[]>();
  const manual: ServerProfile[] = [];
  for (const profile of profiles) {
    byId.set(profile.id, profile);
    if (profile.sourceId) {
      const sourceProfiles = bySource.get(profile.sourceId);
      if (sourceProfiles) sourceProfiles.push(profile);
      else bySource.set(profile.sourceId, [profile]);
    } else {
      manual.push(profile);
    }
  }
  return { byId, bySource, manual };
}

export function profileIdentity(profile: Pick<ServerProfile, 'protocol' | 'host' | 'port'>) {
  return `${profile.protocol}|${profile.host.trim().toLowerCase()}|${profile.port}`;
}

/** Stable newest-first ordering; equal timestamps retain their existing order. */
export function sortProfilesNewestFirst<T extends Pick<ServerProfile, 'createdAt'>>(profiles: T[]): T[] {
  return profiles
    .map((profile, index) => ({ profile, index }))
    .sort((left, right) => right.profile.createdAt - left.profile.createdAt || left.index - right.index)
    .map(({ profile }) => profile);
}

/**
 * Subscription refresh replaces metadata records. Keep the same endpoint when
 * it still appears in the refreshed payload, otherwise remain inside the same
 * Subscription rather than unexpectedly selecting a Manual/default profile.
 */
export function resolveSubscriptionRefreshSelection(
  profiles: ServerProfile[],
  previousSelected: ServerProfile | undefined,
  refreshedSourceId: string,
): string | null {
  if (previousSelected && previousSelected.sourceId !== refreshedSourceId) {
    return resolveSelectedProfileId(profiles, previousSelected.id);
  }

  if (previousSelected) {
    // Refresh reuses ids for unchanged configs, so the exact same config is
    // kept whenever it still exists in this subscription.
    const sameProfile = profiles.find(
      (profile) =>
        profile.id === previousSelected.id &&
        profile.sourceId === refreshedSourceId,
    );
    if (sameProfile) return sameProfile.id;
    const matchingEndpoint = profiles.find((profile) => profile.sourceId === refreshedSourceId && profileIdentity(profile) === profileIdentity(previousSelected));
    if (matchingEndpoint) return matchingEndpoint.id;
  }

  const firstRefreshedProfile = profiles.find((profile) => profile.sourceId === refreshedSourceId);
  return firstRefreshedProfile?.id ?? resolveSelectedProfileId(profiles, previousSelected?.id ?? null);
}

/** Keep the tab the user is browsing unless that source has actually disappeared. */
export function resolveActiveTabKey(tabKeys: string[], requestedKey: string, selectedProfile: ServerProfile | undefined) {
  if (tabKeys.includes(requestedKey)) return requestedKey;
  const selectedKey = selectedProfile?.sourceId ?? 'manual';
  return tabKeys.includes(selectedKey) ? selectedKey : tabKeys[0] ?? 'manual';
}
