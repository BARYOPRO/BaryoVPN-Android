import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import {
  CameraView,
  useCameraPermissions,
  type BarcodeScanningResult,
} from "expo-camera";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";

import { ScreenContainer } from "@/components/screen-container";
import { useColors } from "@/hooks/use-colors";
import { parseConfigInput } from "@/lib/vpn/parser";
import {
  isSubscriptionUrlCandidate,
  normalizeSubscriptionUrl,
  suggestUniqueSubscriptionName,
} from "@/lib/vpn/subscriptions";
import { useVpn } from "@/lib/vpn/VpnProvider";

type ScannerMode = "manual" | "subscription";

export default function QrScannerScreen() {
  const colors = useColors();
  const { mode } = useLocalSearchParams<{ mode?: ScannerMode }>();
  const scannerMode: ScannerMode =
    mode === "subscription" ? "subscription" : "manual";
  const { importProfiles, subscriptions } = useVpn();
  const [permission, requestPermission] = useCameraPermissions();
  const [scanned, setScanned] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [zoom, setZoom] = useState(0.1);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState<{
    title: string;
    detail: string;
  } | null>(null);
  const isSubscriptionScanner = scannerMode === "subscription";
  const scanLock = useRef(false);
  const redirectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { width } = useWindowDimensions();
  const reticleSize = Math.min(Math.max(width - 56, 250), 330);

  useEffect(() => {
    return () => {
      if (redirectTimer.current) clearTimeout(redirectTimer.current);
    };
  }, []);

  const retry = () => {
    setError("");
    setScanned(false);
    setBusy(false);
    scanLock.current = false;
  };

  const openSubscription = () => {
    setError("");
    router.replace("/subscription");
  };

  const onScanned = useCallback(
    async ({ data }: BarcodeScanningResult) => {
      // React state updates are asynchronous. The ref closes the small window
      // where Android can deliver duplicate frames before the next render.
      if (scanLock.current || scanned || busy) return;
      scanLock.current = true;
      setScanned(true);
      setBusy(true);
      setError("");
      try {
        if (isSubscriptionScanner) {
          if (!isSubscriptionUrlCandidate(data)) {
            throw new Error(
              "This QR code does not contain an HTTPS subscription URL. Scan a provider subscription QR code instead.",
            );
          }
          const normalizedUrl = normalizeSubscriptionUrl(data);
          const scannedName = suggestUniqueSubscriptionName(
            subscriptions.map((source) => source.name),
            new URL(normalizedUrl).hostname,
          );
          setSuccess({
            title: "Subscription accepted",
            detail: `${scannedName} is ready to be added securely.`,
          });
          redirectTimer.current = setTimeout(() => {
            router.replace({
              pathname: "/subscription",
              params: { scannedUrl: normalizedUrl, scannedName },
            });
          }, 1100);
          return;
        }

        if (isSubscriptionUrlCandidate(data)) {
          throw new Error(
            "This QR code contains a subscription URL. Manual import does not save subscription links; use Add subscription so its profiles can be refreshed and managed safely.",
          );
        }
        const profiles = parseConfigInput(data);
        await importProfiles(profiles);
        setSuccess({
          title: "Configuration accepted",
          detail: `${profiles.length} profile${profiles.length === 1 ? "" : "s"} imported successfully.`,
        });
        redirectTimer.current = setTimeout(
          () => router.replace("/servers"),
          1100,
        );
      } catch (reason) {
        setError(
          reason instanceof Error
            ? reason.message
            : "This QR code does not contain a supported configuration.",
        );
        setScanned(false);
        scanLock.current = false;
      } finally {
        setBusy(false);
      }
    },
    [busy, importProfiles, isSubscriptionScanner, scanned, subscriptions],
  );

  const handleCameraReady = useCallback(() => {
    setCameraReady(true);
  }, []);

  const handleCameraMountError = useCallback((reason: { message: string }) => {
    setCameraReady(false);
    setError(`Camera could not start: ${reason.message}`);
  }, []);

  if (!permission)
    return (
      <ScreenContainer edges={["top", "bottom", "left", "right"]}>
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      </ScreenContainer>
    );
  if (!permission.granted)
    return (
      <ScreenContainer edges={["top", "bottom", "left", "right"]}>
        <View style={styles.center}>
          <View
            style={[
              styles.permissionIcon,
              { backgroundColor: `${colors.primary}16` },
            ]}
          >
            <MaterialIcons
              name="qr-code-scanner"
              size={34}
              color={colors.primary}
            />
          </View>
          <Text style={[styles.title, { color: colors.foreground }]}>
            Camera access required
          </Text>
          <Text style={[styles.body, { color: colors.muted }]}>
            Baryo VPN uses the camera only to read a{" "}
            {isSubscriptionScanner ? "subscription" : "configuration"} QR code.
            No image is saved or uploaded.
          </Text>
          <Pressable
            onPress={() => void requestPermission()}
            style={[styles.primary, { backgroundColor: colors.primary }]}
          >
            <Text style={styles.primaryText}>Allow camera</Text>
          </Pressable>
          <Pressable
            onPress={() => router.back()}
            style={[styles.secondary, { borderColor: colors.border }]}
          >
            <Text style={[styles.secondaryText, { color: colors.foreground }]}>
              Cancel
            </Text>
          </Pressable>
        </View>
      </ScreenContainer>
    );

  if (success)
    return (
      <ScreenContainer edges={["top", "bottom", "left", "right"]}>
        <View style={styles.successScreen}>
          <View style={styles.logoWrap}>
            <Image
              source={require("../assets/images/icon.png")}
              style={styles.logo}
              resizeMode="contain"
            />
            <View
              style={[
                styles.checkBadge,
                {
                  backgroundColor: colors.success,
                  borderColor: colors.background,
                },
              ]}
            >
              <MaterialIcons name="check" size={23} color="#fff" />
            </View>
          </View>
          <Text style={[styles.successTitle, { color: colors.foreground }]}>
            {success.title}
          </Text>
          <Text style={[styles.successDetail, { color: colors.muted }]}>
            {success.detail}
          </Text>
          <View
            style={[
              styles.successPill,
              { backgroundColor: `${colors.success}14` },
            ]}
          >
            <MaterialIcons
              name="verified-user"
              size={16}
              color={colors.success}
            />
            <Text style={[styles.successPillText, { color: colors.success }]}>
              Validated by Baryo VPN
            </Text>
          </View>
          <Text style={[styles.redirectText, { color: colors.muted }]}>
            Continuing securely…
          </Text>
        </View>
      </ScreenContainer>
    );

  const title = isSubscriptionScanner
    ? "Scan subscription QR"
    : "Scan configuration QR";
  const subtitle = isSubscriptionScanner
    ? "Only an HTTPS subscription URL is accepted"
    : "Subscription QR codes belong in Add subscription";
  const idleHint = isSubscriptionScanner
    ? "Align the subscription QR code inside the frame"
    : "Align the configuration QR code inside the frame";
  const subscriptionDetected =
    !isSubscriptionScanner && error.includes("subscription URL");

  return (
    <ScreenContainer edges={["top", "bottom", "left", "right"]}>
      <View style={styles.container}>
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          zoom={zoom}
          enableTorch={torchEnabled}
          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
          onBarcodeScanned={scanned || busy ? undefined : onScanned}
          onCameraReady={handleCameraReady}
          onMountError={handleCameraMountError}
        />
        <View style={styles.overlay}>
          <View style={styles.topBar}>
            <Pressable
              onPress={() => router.back()}
              style={styles.iconButton}
              accessibilityLabel="Close scanner"
            >
              <MaterialIcons name="close" size={24} color="#fff" />
            </Pressable>
            <View style={styles.topCopy}>
              <Text style={styles.topTitle}>{title}</Text>
              <Text style={styles.topSubtitle}>{subtitle}</Text>
            </View>
          </View>
          <View
            style={[
              styles.reticle,
              { height: reticleSize, width: reticleSize },
            ]}
          >
            <View style={[styles.corner, styles.cornerTL]} />
            <View style={[styles.corner, styles.cornerTR]} />
            <View style={[styles.corner, styles.cornerBL]} />
            <View style={[styles.corner, styles.cornerBR]} />
          </View>
          <View style={styles.toolRow}>
            <Pressable
              onPress={() => setTorchEnabled((enabled) => !enabled)}
              style={[
                styles.toolButton,
                torchEnabled && styles.toolButtonActive,
              ]}
              accessibilityLabel={
                torchEnabled ? "Turn torch off" : "Turn torch on"
              }
            >
              <MaterialIcons
                name={torchEnabled ? "flash-off" : "flash-on"}
                size={20}
                color="#fff"
              />
              <Text style={styles.toolText}>
                {torchEnabled ? "Torch on" : "Torch"}
              </Text>
            </Pressable>
            <View style={styles.zoomControl}>
              <Pressable
                onPress={() =>
                  setZoom((value) =>
                    Math.max(0, Number((value - 0.1).toFixed(2))),
                  )
                }
                disabled={zoom <= 0}
                style={styles.zoomButton}
                accessibilityLabel="Zoom out"
              >
                <MaterialIcons name="remove" size={20} color="#fff" />
              </Pressable>
              <Text style={styles.zoomText}>{Math.round(zoom * 100)}%</Text>
              <Pressable
                onPress={() =>
                  setZoom((value) =>
                    Math.min(1, Number((value + 0.1).toFixed(2))),
                  )
                }
                disabled={zoom >= 1}
                style={styles.zoomButton}
                accessibilityLabel="Zoom in"
              >
                <MaterialIcons name="add" size={20} color="#fff" />
              </Pressable>
            </View>
          </View>
          <View style={styles.bottomCard}>
            <MaterialIcons
              name={isSubscriptionScanner ? "link" : "qr-code-2"}
              size={24}
              color="#fff"
            />
            <View style={styles.bottomCopy}>
              <Text style={styles.bottomText}>
                {busy
                  ? isSubscriptionScanner
                    ? "Checking subscription URL…"
                    : "Validating and saving securely…"
                  : error || (!cameraReady ? "Starting camera…" : idleHint)}
              </Text>
              {error ? (
                <View style={styles.retryRow}>
                  <Pressable
                    onPress={retry}
                    accessibilityLabel="Try scanning again"
                  >
                    <Text style={styles.retry}>Try again</Text>
                  </Pressable>
                  {subscriptionDetected ? (
                    <Pressable
                      onPress={openSubscription}
                      accessibilityLabel="Open Add subscription"
                    >
                      <Text style={styles.retry}>Open Add subscription</Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}
            </View>
          </View>
        </View>
      </View>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#000" },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: "space-between",
    padding: 20,
  },
  topBar: {
    alignItems: "center",
    backgroundColor: "#00000088",
    borderRadius: 18,
    flexDirection: "row",
    gap: 12,
    padding: 12,
  },
  iconButton: {
    alignItems: "center",
    borderRadius: 13,
    height: 42,
    justifyContent: "center",
    width: 42,
  },
  topCopy: { flex: 1, minWidth: 0 },
  topTitle: { color: "#fff", fontSize: 14, fontWeight: "900" },
  topSubtitle: {
    color: "#ffffffBB",
    fontSize: 11,
    fontWeight: "600",
    lineHeight: 15,
    marginTop: 3,
  },
  reticle: {
    alignSelf: "center",
    height: 245,
    position: "relative",
    width: 245,
  },
  corner: { borderColor: "#fff", height: 35, position: "absolute", width: 35 },
  cornerTL: { borderLeftWidth: 4, borderTopWidth: 4, left: 0, top: 0 },
  cornerTR: { borderRightWidth: 4, borderTopWidth: 4, right: 0, top: 0 },
  cornerBL: { borderBottomWidth: 4, borderLeftWidth: 4, bottom: 0, left: 0 },
  cornerBR: { borderBottomWidth: 4, borderRightWidth: 4, bottom: 0, right: 0 },
  toolRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    justifyContent: "center",
  },
  toolButton: {
    alignItems: "center",
    backgroundColor: "#000000AA",
    borderRadius: 14,
    flexDirection: "row",
    gap: 6,
    minHeight: 42,
    paddingHorizontal: 13,
  },
  toolButtonActive: { backgroundColor: "#FFFFFF32" },
  toolText: { color: "#fff", fontSize: 11, fontWeight: "800" },
  zoomControl: {
    alignItems: "center",
    backgroundColor: "#000000AA",
    borderRadius: 14,
    flexDirection: "row",
    minHeight: 42,
    paddingHorizontal: 4,
  },
  zoomButton: {
    alignItems: "center",
    borderRadius: 11,
    height: 34,
    justifyContent: "center",
    width: 34,
  },
  zoomText: {
    color: "#fff",
    fontSize: 11,
    fontWeight: "900",
    minWidth: 38,
    textAlign: "center",
  },
  bottomCard: {
    alignItems: "flex-start",
    backgroundColor: "#000000AA",
    borderRadius: 18,
    flexDirection: "row",
    gap: 10,
    padding: 15,
  },
  bottomCopy: { flex: 1, minWidth: 0 },
  bottomText: {
    color: "#fff",
    fontSize: 11,
    fontWeight: "700",
    lineHeight: 16,
  },
  retryRow: { flexDirection: "row", flexWrap: "wrap", gap: 14, marginTop: 7 },
  retry: {
    color: "#fff",
    fontSize: 11,
    fontWeight: "900",
    textDecorationLine: "underline",
  },
  center: {
    alignItems: "center",
    flex: 1,
    justifyContent: "center",
    padding: 30,
  },
  permissionIcon: {
    alignItems: "center",
    borderRadius: 20,
    height: 70,
    justifyContent: "center",
    marginBottom: 18,
    width: 70,
  },
  title: { fontSize: 18, fontWeight: "900", textAlign: "center" },
  body: {
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 17,
    marginTop: 9,
    maxWidth: 330,
    textAlign: "center",
  },
  primary: {
    borderRadius: 14,
    marginTop: 22,
    paddingHorizontal: 28,
    paddingVertical: 13,
  },
  primaryText: { color: "#fff", fontSize: 12, fontWeight: "900" },
  secondary: {
    borderRadius: 14,
    borderWidth: 1,
    marginTop: 10,
    paddingHorizontal: 28,
    paddingVertical: 13,
  },
  secondaryText: { fontSize: 12, fontWeight: "900" },
  successScreen: {
    alignItems: "center",
    flex: 1,
    justifyContent: "center",
    padding: 28,
  },
  logoWrap: {
    alignItems: "center",
    height: 128,
    justifyContent: "center",
    marginBottom: 24,
    position: "relative",
    width: 128,
  },
  logo: { borderRadius: 30, height: 112, width: 112 },
  checkBadge: {
    alignItems: "center",
    borderRadius: 24,
    borderWidth: 4,
    bottom: 0,
    elevation: 5,
    height: 48,
    justifyContent: "center",
    position: "absolute",
    right: 0,
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 6,
    width: 48,
  },
  successTitle: { fontSize: 18, fontWeight: "900", textAlign: "center" },
  successDetail: {
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 18,
    marginTop: 9,
    maxWidth: 330,
    textAlign: "center",
  },
  successPill: {
    alignItems: "center",
    borderRadius: 14,
    flexDirection: "row",
    gap: 7,
    marginTop: 22,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  successPillText: { fontSize: 11, fontWeight: "900" },
  redirectText: { fontSize: 11, fontWeight: "700", marginTop: 28 },
});
