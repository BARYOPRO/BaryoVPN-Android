import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(new URL("..", import.meta.url).pathname);
const readJson = async (file) => JSON.parse(await readFile(resolve(root, file), "utf8"));
const release = await readJson("release.json");
const gradle = await readFile(resolve(root, "android/app/build.gradle"), "utf8");

if (!/^\d+\.\d+\.\d+$/.test(release.version))
  throw new Error(`release.json has an invalid version: ${release.version}`);
if (!Number.isInteger(release.androidVersionCode) || release.androidVersionCode < 1)
  throw new Error("release.json has an invalid androidVersionCode");
if (!gradle.includes("versionCode = releaseVersionCode") || !gradle.includes("versionName = releaseVersion"))
  throw new Error("Gradle is not consuming release.json as its version source");
if (gradle.includes("versionCode = 322") || gradle.includes('versionName = "2.40.2"'))
  throw new Error("Stale hardcoded Android release metadata remains in Gradle");

console.log(`Release metadata OK: ${release.version} / Build ${release.androidVersionCode}`);
