import { useMemo } from "react";
import {
  AccentPalettes,
  accentColor,
  Colors,
  type ColorScheme,
  type ThemeColorPalette,
} from "@/constants/theme";
import { useColorScheme } from "./use-color-scheme";
import { useThemeContext } from "@/lib/theme-provider";

const EMPTY_PALETTE_OVERRIDE = {} as Partial<ThemeColorPalette>;

/**
 * Returns the current theme's color palette.
 * Usage: const colors = useColors(); then colors.text, colors.background, etc.
 */
export function useColors(colorSchemeOverride?: ColorScheme): ThemeColorPalette {
  const colorSchema = useColorScheme();
  const scheme = (colorSchemeOverride ?? colorSchema ?? "light") as ColorScheme;
  const { accentTheme } = useThemeContext();
  const accent = accentColor(accentTheme, scheme);
  const paletteOverride =
    AccentPalettes[accentTheme]?.[scheme] ?? EMPTY_PALETTE_OVERRIDE;
  return useMemo(
    () => ({
      ...Colors[scheme],
      ...paletteOverride,
      primary: accent,
      tint: accent,
      tabIconSelected: accent,
    }),
    [accent, accentTheme, paletteOverride, scheme],
  );
}
