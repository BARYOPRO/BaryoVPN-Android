/** Pure helpers for the dashboard. No React, so they can be unit tested. */

export type RateParts = { value: string; unit: string };

const RATE_UNITS = ["B/s", "KB/s", "MB/s", "GB/s", "TB/s"] as const;

/** Splits a bytes-per-second value into a short number and its unit. */
export function splitRate(bytesPerSecond: number): RateParts {
  const safe =
    Number.isFinite(bytesPerSecond) &&
    bytesPerSecond > 0 &&
    bytesPerSecond <= 1024 ** 5
      ? bytesPerSecond
      : 0;
  if (safe < 1) return { value: "0", unit: "B/s" };
  const index = Math.min(
    Math.floor(Math.log(safe) / Math.log(1024)),
    RATE_UNITS.length - 1,
  );
  const scaled = safe / Math.pow(1024, index);
  const value =
    index === 0
      ? String(Math.round(scaled))
      : scaled < 10
        ? scaled.toFixed(2)
        : scaled < 100
          ? scaled.toFixed(1)
          : String(Math.round(scaled));
  return { value, unit: RATE_UNITS[index] };
}

export const RATE_HISTORY_LENGTH = 45;

/** Appends one real sample and keeps a fixed-size window. */
export function pushSample(
  history: readonly number[],
  sample: number,
  length: number = RATE_HISTORY_LENGTH,
): number[] {
  const safe = Number.isFinite(sample) && sample > 0 ? sample : 0;
  const next = [...history, safe];
  return next.length > length ? next.slice(next.length - length) : next;
}

/**
 * Upper bound for the chart. A floor keeps a nearly idle connection from
 * looking like a huge spike once the scale auto-fits tiny noise.
 */
export function chartCeiling(
  ...series: ReadonlyArray<readonly number[]>
): number {
  const peak = Math.max(0, ...series.flatMap((values) => [...values]));
  const floor = 8 * 1024;
  if (peak <= floor) return floor;
  const magnitude = Math.pow(2, Math.ceil(Math.log2(peak)));
  return magnitude;
}

export type Point = { x: number; y: number };

/** Maps samples onto a width x height box (y grows downward). */
export function toPoints(
  values: readonly number[],
  width: number,
  height: number,
  ceiling: number,
  length: number = RATE_HISTORY_LENGTH,
): Point[] {
  if (values.length === 0 || width <= 0 || height <= 0) return [];
  const step = width / Math.max(1, length - 1);
  const offset = length - values.length;
  return values.map((value, index) => ({
    x: (offset + index) * step,
    y: height - Math.min(1, Math.max(0, value / ceiling)) * height,
  }));
}

/** Smooth line through the points. Control points never overshoot the data. */
export function linePath(points: readonly Point[]): string {
  if (points.length === 0) return "";
  const [first, ...rest] = points;
  let path = `M ${first.x.toFixed(2)} ${first.y.toFixed(2)}`;
  let previous = first;
  for (const point of rest) {
    const midX = (previous.x + point.x) / 2;
    path += ` C ${midX.toFixed(2)} ${previous.y.toFixed(2)}, ${midX.toFixed(2)} ${point.y.toFixed(2)}, ${point.x.toFixed(2)} ${point.y.toFixed(2)}`;
    previous = point;
  }
  return path;
}

/** Closed path under the line, for the gradient fill. */
export function areaPath(points: readonly Point[], height: number): string {
  if (points.length === 0) return "";
  const line = linePath(points);
  const last = points[points.length - 1];
  const first = points[0];
  return `${line} L ${last.x.toFixed(2)} ${height} L ${first.x.toFixed(2)} ${height} Z`;
}

/** Darkens (negative) or lightens (positive) a #RRGGBB colour. */
export function shade(hex: string, amount: number): string {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return hex;
  const value = parseInt(match[1], 16);
  const channel = (shift: number) => {
    const current = (value >> shift) & 0xff;
    const target = amount < 0 ? 0 : 255;
    return Math.round(current + (target - current) * Math.abs(amount));
  };
  const toHex = (n: number) => n.toString(16).padStart(2, "0");
  return `#${toHex(channel(16))}${toHex(channel(8))}${toHex(channel(0))}`;
}

export function dnsLabel(mode: "custom" | "doh" | "dot" | "system"): string {
  switch (mode) {
    case "doh":
      return "DNS-over-HTTPS";
    case "dot":
      return "DNS-over-TLS";
    case "custom":
      return "Custom DNS";
    default:
      return "System DNS";
  }
}

/** hh:mm:ss session clock. Returns "--:--:--" when there is no session. */
export function formatClock(
  startedAt: number,
  now: number = Date.now(),
): string {
  if (!startedAt || startedAt <= 0) return "--:--:--";
  const total = Math.max(0, Math.floor((now - startedAt) / 1000));
  const pad = (value: number) => String(value).padStart(2, "0");
  const hours = Math.floor(total / 3600);
  return `${pad(hours)}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

/** Compact resolver label for tight UI such as the vitals strip. */
export function dnsShortLabel(
  mode: "custom" | "doh" | "dot" | "system",
): string {
  return mode === "doh"
    ? "DoH"
    : mode === "dot"
      ? "DoT"
      : mode === "custom"
        ? "Custom"
        : "System";
}
