import type { ColorScheme } from "@/constants/theme";

type SchemeTone = { light: string; dark: string };

const tones: Record<string, SchemeTone> = {
  connect: { light: "#2563EB", dark: "#60A5FA" },
  waiting: { light: "#D97706", dark: "#FBBF24" },
  connected: { light: "#DC2626", dark: "#F87171" },
  error: { light: "#B91C1C", dark: "#FCA5A5" },
  success: { light: "#15803D", dark: "#4ADE80" },
  info: { light: "#0891B2", dark: "#22D3EE" },
  neutral: { light: "#64748B", dark: "#94A3B8" },
  purple: { light: "#7C3AED", dark: "#A78BFA" },
};

export function statusTone(
  name: keyof typeof tones,
  scheme: ColorScheme,
): string {
  return tones[name][scheme];
}

export function connectionTone(
  state: "connected" | "connecting" | "disconnecting" | "idle" | "error",
  scheme: ColorScheme,
): string {
  if (state === "connected") return statusTone("connected", scheme);
  if (state === "connecting") return statusTone("connect", scheme);
  if (state === "disconnecting") return statusTone("waiting", scheme);
  if (state === "error") return statusTone("error", scheme);
  return statusTone("neutral", scheme);
}

export function pingTone(
  latencyMs: number | undefined,
  failed: boolean,
  scheme: ColorScheme,
): string {
  if (failed) return statusTone("error", scheme);
  if (latencyMs === undefined) return statusTone("neutral", scheme);
  if (latencyMs <= 180) return statusTone("success", scheme);
  if (latencyMs < 400) return statusTone("waiting", scheme);
  return statusTone("error", scheme);
}

export function trafficTone(
  live: boolean,
  waiting: boolean,
  scheme: ColorScheme,
): string {
  if (live) return statusTone("info", scheme);
  if (waiting) return statusTone("waiting", scheme);
  return statusTone("neutral", scheme);
}
