import { describe, expect, it } from "vitest";

import {
  areaPath,
  chartCeiling,
  dnsLabel,
  linePath,
  pushSample,
  RATE_HISTORY_LENGTH,
  shade,
  splitRate,
  toPoints,
} from "../lib/vpn/dashboard-utils";

describe("splitRate", () => {
  it("never invents traffic from bad input", () => {
    expect(splitRate(0)).toEqual({ value: "0", unit: "B/s" });
    expect(splitRate(-5)).toEqual({ value: "0", unit: "B/s" });
    expect(splitRate(Number.NaN)).toEqual({ value: "0", unit: "B/s" });
    expect(splitRate(Number.POSITIVE_INFINITY)).toEqual({ value: "0", unit: "B/s" });
  });

  it("scales by 1024 with stable precision", () => {
    expect(splitRate(512)).toEqual({ value: "512", unit: "B/s" });
    expect(splitRate(1536)).toEqual({ value: "1.50", unit: "KB/s" });
    expect(splitRate(25 * 1024)).toEqual({ value: "25.0", unit: "KB/s" });
    expect(splitRate(300 * 1024 * 1024)).toEqual({ value: "300", unit: "MB/s" });
    expect(splitRate(5 * 1024 ** 3)).toEqual({ value: "5.00", unit: "GB/s" });
  });
});

describe("rate history", () => {
  it("keeps a fixed window of the newest real samples", () => {
    let history: number[] = [];
    for (let i = 1; i <= RATE_HISTORY_LENGTH + 10; i += 1)
      history = pushSample(history, i);
    expect(history).toHaveLength(RATE_HISTORY_LENGTH);
    expect(history[history.length - 1]).toBe(RATE_HISTORY_LENGTH + 10);
    expect(history[0]).toBe(11);
  });

  it("stores bad samples as zero, never as negative or NaN", () => {
    expect(pushSample([], -1)).toEqual([0]);
    expect(pushSample([], Number.NaN)).toEqual([0]);
  });
});

describe("chart geometry", () => {
  it("uses a floor so idle noise does not fill the chart", () => {
    expect(chartCeiling([10, 20], [5])).toBe(8 * 1024);
  });

  it("scales to the next power of two above the peak", () => {
    expect(chartCeiling([3 * 1024 * 1024])).toBe(4 * 1024 * 1024);
  });

  it("right-aligns a short history so new samples enter from the right", () => {
    const points = toPoints([100, 200], 440, 60, 400, 45);
    expect(points).toHaveLength(2);
    expect(points[1].x).toBeCloseTo(440, 5);
    expect(points[0].x).toBeLessThan(points[1].x);
    // 200 of 400 is half-height; y is measured from the top.
    expect(points[1].y).toBeCloseTo(30, 5);
  });

  it("clamps values above the ceiling inside the box", () => {
    const [point] = toPoints([1e12], 100, 50, 1000, 45);
    expect(point.y).toBe(0);
  });

  it("returns empty geometry for empty input", () => {
    expect(toPoints([], 100, 50, 1000)).toEqual([]);
    expect(linePath([])).toBe("");
    expect(areaPath([], 50)).toBe("");
  });

  it("builds a closed area under the line", () => {
    const points = toPoints([0, 100, 0], 100, 40, 100, 3);
    expect(areaPath(points, 40)).toMatch(/^M .* Z$/);
    expect(linePath(points).startsWith("M 0.00 40.00")).toBe(true);
  });
});

describe("colour helpers", () => {
  it("darkens and lightens without leaving the hex range", () => {
    expect(shade("#808080", -1)).toBe("#000000");
    expect(shade("#808080", 1)).toBe("#ffffff");
    expect(shade("#7C3AED", 0)).toBe("#7c3aed");
  });

  it("returns non-hex input unchanged", () => {
    expect(shade("rgba(1,2,3,0.4)", 0.3)).toBe("rgba(1,2,3,0.4)");
  });
});

describe("dnsLabel", () => {
  it("names the actual resolver mode, not the IP query strategy", () => {
    expect(dnsLabel("doh")).toBe("DNS-over-HTTPS");
    expect(dnsLabel("system")).toBe("System DNS");
  });
});

import { formatClock } from "../lib/vpn/dashboard-utils";

describe("formatClock", () => {
  it("formats elapsed time and never goes negative", () => {
    expect(formatClock(0)).toBe("--:--:--");
    expect(formatClock(1000, 1000 + 3_723_000)).toBe("01:02:03");
    expect(formatClock(5000, 1000)).toBe("00:00:00");
  });
});
