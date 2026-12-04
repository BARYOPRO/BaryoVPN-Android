import { describe, expect, it } from "vitest";

import { preferredUpdateAbis, selectAbiAsset } from "../lib/update-abi";

const assets = [
  { name: "BaryoVPN-2.40.14-Build334-arm64-v8a.apk" },
  { name: "BaryoVPN-2.40.14-Build334-armeabi-v7a.apk" },
  { name: "BaryoVPN-2.40.14-Build334-universal.apk" },
  { name: "BaryoVPN-2.40.14-Build334-x86.apk" },
  { name: "BaryoVPN-2.40.14-Build334-x86_64.apk" },
];

describe("strict updater ABI selection", () => {
  it("prioritizes arm64-v8a even when Android reports armeabi-v7a first", () => {
    const info = {
      apkAbis: ["arm64-v8a"],
      deviceAbis: ["armeabi-v7a", "arm64-v8a"],
      device64Abis: ["arm64-v8a"],
    };

    expect(preferredUpdateAbis(info)).toEqual(["arm64-v8a"]);
    expect(selectAbiAsset(assets, info)?.name).toContain("arm64-v8a.apk");
  });

  it("never downgrades a 64-bit device to armeabi-v7a", () => {
    const info = {
      apkAbis: ["arm64-v8a"],
      deviceAbis: ["armeabi-v7a", "arm64-v8a"],
      device64Abis: ["arm64-v8a"],
    };
    const only32BitRelease = [assets[1]];

    expect(selectAbiAsset(only32BitRelease, info)).toBeNull();
  });

  it("selects armeabi-v7a on a genuinely 32-bit ARM device", () => {
    const info = {
      apkAbis: ["armeabi-v7a"],
      deviceAbis: ["armeabi-v7a"],
      device64Abis: [],
    };

    expect(selectAbiAsset(assets, info)?.name).toContain("armeabi-v7a.apk");
  });
});
