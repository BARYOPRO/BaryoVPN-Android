import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const settingsSource = readFileSync(
  resolve(__dirname, "../app/(tabs)/settings.tsx"),
  "utf8",
);

describe("settings layout contract", () => {
  it("keeps three main cards and makes their inner sections expandable", () => {
    expect(settingsSource).toContain("styles.groupTabs");
    expect(settingsSource).toContain("styles.selectedPrimaryCard");
    expect(settingsSource).toContain("<GroupTabs");
    expect(settingsSource).toContain("styles.selectedPrimaryCard");
    expect(settingsSource).toContain('group === "transport"');
    expect(settingsSource).toContain('group === "system"');
    expect(settingsSource).toContain("function CollapsibleSection");
    expect(settingsSource).toContain("accessibilityState={{ expanded: open }}");
    expect(settingsSource).toContain(
      'name={open ? "expand-less" : "expand-more"}',
    );
    expect(settingsSource).toContain("number: string;");
    expect(settingsSource).toContain("styles.innerSectionNumber");
    expect(settingsSource).toContain('<CollapsibleSection number="2"');
    expect(settingsSource).toContain('<CollapsibleSection number="8"');
    expect(settingsSource).toContain('title="Theme & accent"');
    expect(settingsSource).toContain('Theme mode');
    expect(settingsSource).toContain('id: "network"');
    expect(settingsSource).toContain('id: "transport"');
    expect(settingsSource).toContain('id: "system"');
    expect(settingsSource).not.toContain("styles.accordionList");
  });
});
