import type { ConnectionOrigin, ConnectionStatus } from "./types";

/**
 * DNA provenance is an app-side start intent, not a native-reported tunnel
 * property. Only show it after the native status reaches connected.
 */
export function connectedDnaLabel(
  status: Pick<ConnectionStatus, "state">,
  origin: ConnectionOrigin | null,
): string | null {
  if (status.state !== "connected" || origin?.kind !== "dna") return null;
  return `Connected via ${origin.dnaName}`;
}
