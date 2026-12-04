import { describe, expect, it } from "vitest";

import { mergeSettings } from "../lib/update-settings-merge";

type Settings = {
  autoUpdate: boolean;
  checkTime: string;
  interval: "6h" | "12h" | "24h" | "weekly";
  lastSuccessfulUpdate: number | null;
  lastNotifiedTag: string | null;
};

const defaults: Settings = {
  autoUpdate: false,
  checkTime: "09:00",
  interval: "24h",
  lastSuccessfulUpdate: null,
  lastNotifiedTag: null,
};

describe("mergeSettings", () => {
  it("keeps persisted values instead of replacing them with defaults", () => {
    expect(
      mergeSettings(defaults, {
        autoUpdate: true,
        checkTime: "21:30",
        lastSuccessfulUpdate: 123,
        lastNotifiedTag: "v2.40.7",
      }),
    ).toEqual({
      ...defaults,
      autoUpdate: true,
      checkTime: "21:30",
      lastSuccessfulUpdate: 123,
      lastNotifiedTag: "v2.40.7",
    });
  });

  it("applies pre-load patches after persisted values", () => {
    expect(
      mergeSettings(
        defaults,
        { autoUpdate: true, interval: "weekly", lastSuccessfulUpdate: 123 },
        [{ autoUpdate: false }, { lastNotifiedTag: "v2.40.8" }],
      ),
    ).toEqual({
      ...defaults,
      autoUpdate: false,
      interval: "weekly",
      lastSuccessfulUpdate: 123,
      lastNotifiedTag: "v2.40.8",
    });
  });

  it("ignores corrupt or non-object persisted values", () => {
    expect(mergeSettings(defaults, "not-json")).toEqual(defaults);
    expect(mergeSettings(defaults, null)).toEqual(defaults);
    expect(mergeSettings(defaults, ["unexpected"])).toEqual(defaults);
  });
});
