import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  Appearance,
  View,
  useColorScheme as useSystemColorScheme,
} from "react-native";
import { colorScheme as nativewindColorScheme, vars } from "nativewind";

import {
  AccentPalettes,
  accentColor,
  SchemeColors,
  type AccentTheme,
  type ColorScheme,
} from "@/constants/theme";

type ThemeContextValue = {
  colorScheme: ColorScheme;
  setColorScheme: (scheme: ColorScheme) => void;
  accentTheme: AccentTheme;
  setAccentTheme: (accent: AccentTheme) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useSystemColorScheme() ?? "light";
  const [colorScheme, setColorSchemeState] =
    useState<ColorScheme>(systemScheme);
  const [accentTheme, setAccentThemeState] = useState<AccentTheme>("purple");

  const applyScheme = useCallback(
    (scheme: ColorScheme, accent: AccentTheme) => {
      nativewindColorScheme.set(scheme);
      Appearance.setColorScheme?.(scheme);
      if (typeof document !== "undefined") {
        const root = document.documentElement;
        root.dataset.theme = scheme;
        root.classList.toggle("dark", scheme === "dark");
        const palette = {
          ...SchemeColors[scheme],
          ...AccentPalettes[accent]?.[scheme],
          primary: accentColor(accent, scheme),
        };
        Object.entries(palette).forEach(([token, value]) => {
          root.style.setProperty(`--color-${token}`, value);
        });
      }
    },
    [],
  );

  const setColorScheme = useCallback((scheme: ColorScheme) => {
    setColorSchemeState((current) => (current === scheme ? current : scheme));
  }, []);

  const setAccentTheme = useCallback((accent: AccentTheme) => {
    setAccentThemeState((current) => (current === accent ? current : accent));
  }, []);

  useEffect(() => {
    applyScheme(colorScheme, accentTheme);
  }, [accentTheme, applyScheme, colorScheme]);

  const themeVariables = useMemo(() => {
    const base = {
      ...SchemeColors[colorScheme],
      ...AccentPalettes[accentTheme]?.[colorScheme],
    };
    return vars({
      "color-primary": accentColor(accentTheme, colorScheme),
      "color-background": base.background,
      "color-surface": base.surface,
      "color-foreground": base.foreground,
      "color-muted": base.muted,
      "color-border": base.border,
      "color-success": base.success,
      "color-warning": base.warning,
      "color-error": base.error,
    });
  }, [accentTheme, colorScheme]);

  const value = useMemo(
    () => ({
      colorScheme,
      setColorScheme,
      accentTheme,
      setAccentTheme,
    }),
    [accentTheme, colorScheme, setAccentTheme, setColorScheme],
  );
  return (
    <ThemeContext.Provider value={value}>
      <View style={[{ flex: 1 }, themeVariables]}>{children}</View>
    </ThemeContext.Provider>
  );
}

export function useThemeContext(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useThemeContext must be used within ThemeProvider");
  }
  return ctx;
}
