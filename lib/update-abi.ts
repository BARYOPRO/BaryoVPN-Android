export type ReleaseAbiAsset = {
  name: string;
};

export type InstalledAbiInfo = {
  apkAbis: string[];
  deviceAbis: string[];
  device64Abis?: string[];
};

const ABI_64 = new Set(["arm64-v8a", "x86_64"]);

function unique(values: string[]) {
  return [...new Set(values.filter(Boolean))];
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function assetSupportsAbi(name: string, abi: string) {
  const pattern = new RegExp(`(?:^|-)${escapeRegExp(abi)}(?:-|\\.apk$)`, "i");
  return pattern.test(name);
}

export function preferredUpdateAbis(info: InstalledAbiInfo) {
  const reported64 = info.device64Abis ?? info.deviceAbis.filter((abi) => ABI_64.has(abi));
  const is64BitDevice = reported64.length > 0;

  // On a 64-bit device, never fall back to armeabi-v7a. A 32-bit APK may run
  // on some 64-bit phones but can omit the 64-bit native engine and reproduce
  // the exact startup/crash problem the updater is meant to prevent.
  if (is64BitDevice) {
    return unique([
      ...reported64,
      ...info.apkAbis.filter((abi) => ABI_64.has(abi)),
    ]);
  }

  return unique(info.deviceAbis.length ? info.deviceAbis : info.apkAbis);
}

export function selectAbiAsset<T extends ReleaseAbiAsset>(
  assets: T[],
  info: InstalledAbiInfo | null,
): T | null {
  if (!info) return null;
  return (
    preferredUpdateAbis(info)
      .map((abi) => assets.find((asset) => asset.name.toLowerCase().endsWith(".apk") && assetSupportsAbi(asset.name, abi)))
      .find((asset): asset is T => Boolean(asset)) ?? null
  );
}
