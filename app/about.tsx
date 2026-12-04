import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import Constants from "expo-constants";
import { Stack } from "expo-router";
import { type ReactNode } from "react";
import {
  Linking,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { ScreenContainer } from "@/components/screen-container";
import { useColors } from "@/hooks/use-colors";

function Pill({
  icon,
  label,
  color,
}: {
  icon: keyof typeof MaterialIcons.glyphMap;
  label: string;
  color: string;
}) {
  return (
    <View style={[styles.pill, { backgroundColor: `${color}18` }]}>
      <MaterialIcons name={icon} size={14} color={color} />
      <Text style={[styles.pillText, { color }]}>{label}</Text>
    </View>
  );
}

function InfoCard({
  icon,
  title,
  children,
  accent,
}: {
  icon: keyof typeof MaterialIcons.glyphMap;
  title: string;
  children: ReactNode;
  accent: string;
}) {
  const colors = useColors();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: `${accent}2C` },
      ]}
    >
      <View style={[styles.cardIcon, { backgroundColor: `${accent}18` }]}>
        <MaterialIcons name={icon} size={20} color={accent} />
      </View>
      <View style={styles.cardCopy}>
        <Text style={[styles.cardTitle, { color: colors.foreground }]}>
          {title}
        </Text>
        {children}
      </View>
    </View>
  );
}

function Capability({
  icon,
  title,
  detail,
  accent,
}: {
  icon: keyof typeof MaterialIcons.glyphMap;
  title: string;
  detail: string;
  accent: string;
}) {
  const colors = useColors();
  return (
    <View style={[styles.capability, { backgroundColor: `${accent}0D` }]}>
      <MaterialIcons name={icon} size={18} color={accent} />
      <Text style={[styles.capabilityTitle, { color: colors.foreground }]}>
        {title}
      </Text>
      <Text style={[styles.capabilityDetail, { color: colors.muted }]}>
        {detail}
      </Text>
    </View>
  );
}

export default function AboutScreen() {
  const colors = useColors();
  const metadata = (Constants.expoConfig?.extra ?? {}) as {
    releaseDate?: string;
    xrayVersion?: string;
  };
  const version = Constants.expoConfig?.version ?? "unknown";
  const build = Constants.expoConfig?.android?.versionCode ?? 0;
  const releaseDate = metadata.releaseDate ?? "2026-11-15";
  const xrayVersion = metadata.xrayVersion ?? "v26.11.9";
  const openUrl = (url: string) => {
    void Linking.openURL(url).catch(() => undefined);
  };

  return (
    <ScreenContainer
      className="flex-1"
      edges={["top", "bottom", "left", "right"]}
    >
      <Stack.Screen
        options={{
          title: "About",
          headerShown: true,
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.foreground,
          headerShadowVisible: false,
          headerTitleStyle: { fontWeight: "800" },
        }}
      />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View
          style={[
            styles.hero,
            {
              backgroundColor: `${colors.primary}12`,
              borderColor: `${colors.primary}30`,
            },
          ]}
        >
          <Image
            source={require("../assets/images/baryovpn-logo.png")}
            style={styles.brandLogo}
            resizeMode="contain"
            accessibilityLabel="BaryoVPN logo"
          />
          <View style={styles.heroHeading}>
            <Text style={[styles.eyebrow, { color: colors.primary }]}>
              BARYO VPN
            </Text>
            <View
              style={[
                styles.versionBadge,
                { backgroundColor: `${colors.primary}20` },
              ]}
            >
              <Text style={[styles.versionText, { color: colors.primary }]}>
                v{version}
              </Text>
            </View>
          </View>
          <Text style={[styles.title, { color: colors.foreground }]}> 
            Private routing, clearly organized.
          </Text>
          <Text style={[styles.subtitle, { color: colors.muted }]}> 
            A focused Android VPN client for organized profiles, clear controls
            and dependable everyday connectivity.
          </Text>
          <View style={styles.pills}>
            <Pill
              icon="verified-user"
              label="LOCAL-FIRST"
              color={colors.primary}
            />
            <Pill icon="vpn-lock" label="NATIVE VPN" color={colors.success} />
            <Pill
              icon="update"
              label={`BUILD ${build}`}
              color={colors.warning}
            />
          </View>
        </View>

        <View
          style={[
            styles.ownershipNotice,
            {
              backgroundColor: `${colors.error}12`,
              borderColor: `${colors.error}65`,
            },
          ]}
        >
          <View style={[styles.ownershipIcon, { backgroundColor: `${colors.error}1F` }]}>
            <MaterialIcons name="gavel" size={21} color={colors.error} />
          </View>
          <View style={styles.ownershipCopy}>
            <Text style={[styles.ownershipEyebrow, { color: colors.error }]}>PRODUCT NOTICE</Text>
            <Text style={[styles.ownershipTitle, { color: colors.foreground }]}>Created and maintained by Ehsan Farzian</Text>
            <Text style={[styles.ownershipBody, { color: colors.muted }]}>Copyright © 2026 Ehsan Farzian. BaryoVPN is distributed as a signed Android application with user-controlled configuration and updates.</Text>
          </View>
        </View>

        <View style={styles.capabilities}>
          <Capability
            icon="vpn-lock"
            title="Native tunnel"
            detail="Android VpnService"
            accent={colors.primary}
          />
          <Capability
            icon="security"
            title="Protected secrets"
            detail="Stored locally"
            accent={colors.success}
          />
          <Capability
            icon="tune"
            title="Fine control"
            detail="DNS · routes · apps"
            accent={colors.warning}
          />
          <Capability
            icon="security-update-good"
            title="Stability guard"
            detail="Measured recovery"
            accent={colors.primary}
          />
        </View>

        <Text style={[styles.section, { color: colors.foreground }]}>
          What BaryoVPN does
        </Text>
        <InfoCard
          icon="dashboard"
          title="One control center"
          accent={colors.primary}
        >
          <Text style={[styles.body, { color: colors.muted }]}>
            Connect, inspect measured traffic, choose routes and manage DNS from
            one calm, focused dashboard.
          </Text>
        </InfoCard>
        <InfoCard
          icon="hub"
          title="Works with your configurations"
          accent={colors.success}
        >
          <Text style={[styles.body, { color: colors.muted }]}>
            Import supported VLESS, VMess, Trojan, Shadowsocks, SOCKS5 and HTTP
            profiles from links, JSON, Base64 or Clash/Mihomo YAML. Transport
            details are detected and preserved whenever the profile provides them.
          </Text>
        </InfoCard>
        <InfoCard
          icon="speed"
          title="Practical performance tools"
          accent={colors.warning}
        >
          <Text style={[styles.body, { color: colors.muted }]}>
            DNS, routing, transport diagnostics, measured latency and connection
            recovery help you understand and tune the connection without hidden work.
          </Text>
        </InfoCard>
        <InfoCard
          icon="swap-vert"
          title="Transport-aware parsing"
          accent={colors.primary}
        >
          <Text style={[styles.body, { color: colors.muted }]}>
            Supported links retain their host, port, path, transport and TLS or
            REALITY settings. Unsupported protocols are identified clearly rather
            than being silently converted into an unsafe or incomplete profile.
          </Text>
        </InfoCard>

        <Text style={[styles.section, { color: colors.foreground }]}>
          Latest release
        </Text>
        <InfoCard
          icon="new-releases"
          title={`Version ${version} · build ${build}`}
          accent={colors.primary}
        >
          <Text style={[styles.body, { color: colors.muted }]}> 
            Released {releaseDate}. BaryoVPN {version} / Build {build} brings a
            more compact interface across Home, Servers and Settings, with
            smoother profile switching and clearer information on smaller screens.
          </Text>
          <View style={[styles.releaseRow, { borderTopColor: colors.border }]}>
            <MaterialIcons
              name="check-circle"
              size={16}
              color={colors.success}
            />
            <Text style={[styles.releaseText, { color: colors.muted }]}>
              Signed release · no Metro required
            </Text>
          </View>
          <View style={styles.releaseRow}>
            <MaterialIcons
              name="check-circle"
              size={16}
              color={colors.success}
            />
            <Text style={[styles.releaseText, { color: colors.muted }]}>
              Five ABI variants · architecture-aware download
            </Text>
          </View>
          <View style={styles.releaseRow}>
            <MaterialIcons
              name="memory"
              size={16}
              color={colors.success}
            />
            <Text style={[styles.releaseText, { color: colors.muted }]}> 
              Xray {xrayVersion} · verified native core
            </Text>
          </View>
        </InfoCard>

        <InfoCard
          icon="notifications-active"
          title="Release-aware updates"
          accent={colors.primary}
        >
          <Text style={[styles.body, { color: colors.muted }]}> 
            Update Center checks the official release feed, selects the correct ABI,
            validates the expected file and SHA-256 digest, and keeps the download
            and installation under your control. New releases are shown clearly
            before any action is taken.
          </Text>
        </InfoCard>

        <Text style={[styles.section, { color: colors.foreground }]}> 
          Privacy and boundaries
        </Text>
        <InfoCard
          icon="lock"
          title="Your profiles stay on your device"
          accent={colors.success}
        >
          <Text style={[styles.body, { color: colors.muted }]}>
            Configuration secrets remain in protected local storage. BaryoVPN does not
            upload your server credentials, traffic statistics or diagnostic
            logs to a Baryo service.
          </Text>
        </InfoCard>
        <InfoCard
          icon="gpp-good"
          title="Clear boundaries"
          accent={colors.primary}
        >
          <Text style={[styles.body, { color: colors.muted }]}>
            BaryoVPN is a network client, not a promise of speed or server
            availability. It does not install a certificate authority or decrypt
            HTTPS content. Use only configurations you are authorized to use.
          </Text>
        </InfoCard>

        <Text style={[styles.section, { color: colors.foreground }]}>
          Support
        </Text>
        <InfoCard icon="telegram" title="Telegram" accent={colors.primary}>
          <Text style={[styles.body, { color: colors.muted }]}>
            Product feedback and support
          </Text>
          <Pressable
            onPress={() => openUrl("https://t.me/Owlhappy")}
            accessibilityRole="link"
            hitSlop={8}
          >
            <Text style={[styles.link, { color: colors.primary }]}>
              @Owlhappy
            </Text>
          </Pressable>
        </InfoCard>
        <InfoCard icon="email" title="Email" accent={colors.success}>
          <Text style={[styles.body, { color: colors.muted }]}>Product feedback and support</Text>
          <Pressable
            onPress={() => openUrl("mailto:Ehsanfarzian2025@outlook.com")}
            accessibilityRole="link"
            accessibilityLabel="Email BaryoVPN support"
            hitSlop={8}
          >
            <Text style={[styles.link, { color: colors.success }]}>Ehsanfarzian2025@outlook.com</Text>
          </Pressable>
        </InfoCard>

        <View style={[styles.footer, { borderTopColor: colors.border }]}>
          <Text style={[styles.footerTitle, { color: colors.foreground }]}>
            Baryo VPN
          </Text>
          <Text style={[styles.footerText, { color: colors.muted }]}>
            Version {version} · build {build}
          </Text>
          <Text style={[styles.footerText, { color: colors.muted }]}>
            © 2026 Ehsan Farzian · BaryoVPN · Built for clear, user-controlled connectivity
          </Text>
        </View>
      </ScrollView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 34 },
  hero: {
    borderRadius: 26,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 20,
  },
  brandLogo: {
    alignSelf: "center",
    height: 118,
    marginBottom: 8,
    width: 170,
  },
  heroHeading: { alignItems: "center", flexDirection: "row", gap: 8 },
  eyebrow: { fontSize: 10, fontWeight: "900", letterSpacing: 1.4 },
  versionBadge: { borderRadius: 100, paddingHorizontal: 8, paddingVertical: 4 },
  versionText: { fontSize: 10, fontWeight: "900" },
  title: {
    fontSize: 17,
    fontWeight: "900",
    letterSpacing: -0.8,
    lineHeight: 25,
    marginTop: 8,
  },
  subtitle: { fontSize: 11, fontWeight: "600", lineHeight: 16, marginTop: 8 },
  pills: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 16 },
  pill: {
    alignItems: "center",
    borderRadius: 100,
    flexDirection: "row",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 7,
  },
  pillText: { fontSize: 8, fontWeight: "900", letterSpacing: 0.65 },
  capabilities: { flexDirection: "row", gap: 7, marginTop: 11 },
  ownershipNotice: {
    alignItems: "flex-start",
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: "row",
    gap: 11,
    marginTop: 12,
    padding: 14,
  },
  ownershipIcon: {
    alignItems: "center",
    borderRadius: 13,
    height: 42,
    justifyContent: "center",
    width: 42,
  },
  ownershipCopy: { flex: 1, minWidth: 0 },
  ownershipEyebrow: { fontSize: 10, fontWeight: "900", letterSpacing: 1.1 },
  ownershipTitle: { fontSize: 12, fontWeight: "900", lineHeight: 17, marginTop: 3 },
  ownershipBody: { fontSize: 11, fontWeight: "600", lineHeight: 15, marginTop: 5 },
  capability: { borderRadius: 15, flex: 1, minWidth: 0, padding: 11 },
  capabilityTitle: { fontSize: 10, fontWeight: "900", marginTop: 6 },
  capabilityDetail: {
    fontSize: 9,
    fontWeight: "600",
    lineHeight: 13,
    marginTop: 2,
  },
  section: { fontSize: 13, fontWeight: "900", marginBottom: 8, marginTop: 22 },
  card: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 11,
    marginBottom: 9,
    padding: 14,
  },
  cardIcon: {
    alignItems: "center",
    borderRadius: 13,
    height: 42,
    justifyContent: "center",
    width: 42,
  },
  cardCopy: { flex: 1, minWidth: 0 },
  cardTitle: { fontSize: 11, fontWeight: "900" },
  body: { fontSize: 10, fontWeight: "600", lineHeight: 15, marginTop: 5 },
  releaseRow: {
    alignItems: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 7,
    marginTop: 10,
    paddingTop: 10,
  },
  releaseText: { flex: 1, fontSize: 11, fontWeight: "700" },
  link: { fontSize: 11, fontWeight: "900", lineHeight: 17, marginTop: 4 },
  footer: {
    alignItems: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: 25,
    paddingTop: 20,
  },
  footerTitle: { fontSize: 13, fontWeight: "900" },
  footerText: {
    fontSize: 11,
    fontWeight: "600",
    lineHeight: 16,
    marginTop: 4,
    textAlign: "center",
  },
});
