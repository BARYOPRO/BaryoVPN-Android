import { performance } from "node:perf_hooks";

import { parseConfigInput } from "../lib/vpn/parser";
import { indexProfiles } from "../lib/vpn/selection";
import type { ServerProfile } from "../lib/vpn/types";

const COUNT = 1000;
const protocols = ["vless", "vmess", "trojan", "shadowsocks"] as const;

function base64(value: string) {
  return Buffer.from(value, "utf8").toString("base64url");
}

function makeInput() {
  return Array.from({ length: COUNT }, (_, index) => {
    const protocol = protocols[index % protocols.length];
    const host = `edge-${String(index).padStart(4, "0")}.example.net`;
    const port = 443 + (index % 17);
    const name = `${protocol.toUpperCase()} · Region ${index % 20} · ${index + 1}`;
    if (protocol === "vless") {
      return `vless://00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}@${host}:${port}?type=ws&security=tls&sni=${host}&host=${host}&path=%2Fedge%2F${index % 10}#${encodeURIComponent(name)}`;
    }
    if (protocol === "vmess") {
      return `vmess://${base64(JSON.stringify({ v: "2", ps: name, add: host, port, id: "00000000-0000-4000-8000-" + String(index + 1).padStart(12, "0"), aid: "0", net: "ws", type: "none", host, path: `/edge/${index % 10}`, tls: "tls", sni: host }))}`;
    }
    if (protocol === "trojan") {
      return `trojan://password-${index}@${host}:${port}?security=tls&sni=${host}&type=tcp#${encodeURIComponent(name)}`;
    }
    return `ss://${base64(`aes-128-gcm:password-${index}@${host}:${port}`)}#${encodeURIComponent(name)}`;
  }).join("\n");
}

function profileFromInput(input: ReturnType<typeof parseConfigInput>[number], index: number): ServerProfile {
  return {
    id: `profile-${index}`,
    name: input.name || `${input.protocol.toUpperCase()} · ${input.host}`,
    protocol: input.protocol,
    host: input.host,
    port: input.port,
    createdAt: index,
    updatedAt: index,
    isDefault: index === 0,
    configFingerprint: `config-${index}`,
    metadataFingerprint: `metadata-${index}`,
    changeState: "new",
    kind: input.kind ?? "xray",
  };
}

function measure<T>(label: string, fn: () => T) {
  const start = performance.now();
  const value = fn();
  const elapsed = performance.now() - start;
  return { label, elapsedMs: elapsed, value };
}

const input = makeInput();
const inputBytes = Buffer.byteLength(input, "utf8");
const parsed = measure("parseConfigInput(1000)", () => parseConfigInput(input));
const profiles = parsed.value.map(profileFromInput);
const indexed = measure("indexProfiles(1000)", () => indexProfiles(profiles));
const serialized = measure("JSON.stringify(1000 profiles)", () => JSON.stringify(profiles));
const deserialized = measure("JSON.parse(1000 profiles)", () => JSON.parse(serialized.value) as ServerProfile[]);
const sorted = measure("sort by name", () => [...profiles].sort((a, b) => a.name.localeCompare(b.name)));
const sortedLatency = measure("sort by latency", () => [...profiles].sort((a, b) => a.createdAt - b.createdAt));
const repeatedSort = measure("100x sort/render preparation", () => {
  let current = profiles;
  for (let i = 0; i < 100; i += 1) current = [...current].sort((a, b) => a.name.localeCompare(b.name));
  return current.length;
});
const visibleWindow = profiles.slice(0, 12);
const visibleRender = measure("prepare initial FlatList window (12)", () => visibleWindow.map((item) => `${item.id}:${item.name}:${item.host}:${item.port}`));

const results = {
  count: COUNT,
  parsedCount: profiles.length,
  inputKiB: Number((inputBytes / 1024).toFixed(2)),
  serializedKiB: Number((Buffer.byteLength(serialized.value, "utf8") / 1024).toFixed(2)),
  timingsMs: {
    parse: Number(parsed.elapsedMs.toFixed(3)),
    stringify: Number(serialized.elapsedMs.toFixed(3)),
    jsonParse: Number(deserialized.elapsedMs.toFixed(3)),
    sortName: Number(sorted.elapsedMs.toFixed(3)),
    sortLatency: Number(sortedLatency.elapsedMs.toFixed(3)),
    indexProfiles: Number(indexed.elapsedMs.toFixed(3)),
    repeatedSort100x: Number(repeatedSort.elapsedMs.toFixed(3)),
    initialFlatListWindow: Number(visibleRender.elapsedMs.toFixed(3)),
  },
  memory: {
    heapUsedMiB: Number((process.memoryUsage().heapUsed / 1024 / 1024).toFixed(2)),
  },
};
console.log(JSON.stringify(results, null, 2));
