export type ProtectedUsageCounter = {
  profileId: string;
  sessionId: string;
  pendingBytes: number;
  lastFlushedAt: number;
};

export function restoreProtectedUsagePending(
  current: ProtectedUsageCounter | null,
  profileId: string,
  sessionId: string,
  pendingBytes: number,
) {
  if (
    current?.profileId !== profileId ||
    current.sessionId !== sessionId
  ) {
    return;
  }

  current.pendingBytes += pendingBytes;
  current.lastFlushedAt = 0;
}

export async function flushProtectedUsageSafely<T>(
  operation: () => Promise<T>,
  onFailure: () => void,
): Promise<T | undefined> {
  try {
    return await operation();
  } catch {
    onFailure();
    return undefined;
  }
}
