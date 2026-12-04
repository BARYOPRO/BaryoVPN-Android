import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(
  resolve(__dirname, "../app/qr-scanner.tsx"),
  "utf8",
);

describe("QR scanner reliability contract", () => {
  it("keeps QR-only native scanning and adds camera controls", () => {
    expect(source).toContain('barcodeTypes: ["qr"]');
    expect(source).toContain("zoom={zoom}");
    expect(source).toContain("enableTorch={torchEnabled}");
    expect(source).toContain("accessibilityLabel=\"Zoom in\"");
    expect(source).toContain('"Turn torch on"');
  });

  it("guards duplicate frames and cleans delayed navigation", () => {
    expect(source).toContain("const scanLock = useRef(false)");
    expect(source).toContain("if (scanLock.current || scanned || busy) return;");
    expect(source).toContain("clearTimeout(redirectTimer.current)");
    expect(source).toContain(
      "onBarcodeScanned={scanned || busy ? undefined : onScanned}",
    );
  });

  it("reports camera readiness and mount failures to the user", () => {
    expect(source).toContain("onCameraReady={handleCameraReady}");
    expect(source).toContain("onMountError={handleCameraMountError}");
    expect(source).toContain('Camera could not start: ${reason.message}');
    expect(source).toContain('!cameraReady ? "Starting camera…" : idleHint');
  });
});
