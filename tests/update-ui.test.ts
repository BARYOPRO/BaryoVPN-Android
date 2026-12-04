import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const updateSource = readFileSync(resolve(__dirname, "../app/update.tsx"), "utf8");
const settingsSource = readFileSync(
  resolve(__dirname, "../app/(tabs)/settings.tsx"),
  "utf8",
);

describe("update UI safety contract", () => {
  it("exposes version, schedule, network and charging controls", () => {
    expect(updateSource).toContain("CURRENT_VERSION");
    expect(updateSource).toContain("Automatic updates");
    expect(updateSource).toContain("Every 5 minutes");
    expect(updateSource).toContain("Every 6 hours");
    expect(updateSource).toContain("Every 12 hours");
    expect(updateSource).toContain("Every 24 hours");
    expect(updateSource).toContain("Weekly");
    expect(updateSource).toContain("Wi-Fi only");
    expect(updateSource).toContain("Charging only");
    expect(updateSource).toContain("Last checked");
    expect(updateSource).toContain("Last successful update");
  });

  it("requires explicit confirmation before download and installation", () => {
    expect(updateSource).toContain('Alert.alert(\n      "Download update?"');
    expect(updateSource).toContain('Alert.alert(\n      "Install update?"');
    expect(updateSource).toContain("createDownloadResumable");
    expect(updateSource).toContain("totalBytesWritten");
    expect(updateSource).toContain("getContentUriAsync");
    expect(updateSource).toContain("openApkInstallerAsync");
    expect(updateSource).not.toContain("Linking.openURL");
    expect(updateSource).toContain("Android installer was opened");
  });

  it("provides release asset and security metadata before download", () => {
    expect(updateSource).toContain("APK size");
    expect(updateSource).toContain("Selected APK");
    expect(updateSource).toContain("Installed APK ABI");
    expect(updateSource).toContain("Published SHA-256");
    expect(updateSource).toContain("RELEASE NOTES");
  });

  it("is reachable from Settings", () => {
    expect(settingsSource).toContain('title="Updates"');
    expect(settingsSource).toContain('router.push("/update" as never)');
  });
});
