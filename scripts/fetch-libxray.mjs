import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const target = resolve('modules/baryo-vpn-native/android/libs/libXray.aar');
const engineVersion = 'v26.11.9';
const expectedAarSha256 = 'cfbd08c3f9bbdfff417ec002718f08746747e2e39f2585cfe7920541e8d79fd8';
const aarBytes = await readFile(target);
const aarDigest = createHash('sha256').update(aarBytes).digest('hex');

if (aarBytes.length === 0) {
  throw new Error(`Native engine artifact is empty: ${target}`);
}
if (aarDigest !== expectedAarSha256) {
  throw new Error(`Native engine checksum mismatch. Expected ${expectedAarSha256}, got ${aarDigest}.`);
}

console.log(`Verified patched libXray/Xray-core ${engineVersion} Android engine (${aarDigest}) at ${target}`);
