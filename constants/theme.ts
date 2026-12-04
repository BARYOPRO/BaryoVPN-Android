/**
 * Thin re-exports so consumers don't need to know about internal theme plumbing.
 * Full implementation lives in lib/_core/theme.ts.
 */
export {
  Colors,
  AccentPalettes,
  Fonts,
  SchemeColors,
  AccentColors,
  FusionSpectrum,
  accentColor,
  ThemeColors,
  type ColorScheme,
  type AccentTheme,
  type ThemeColorPalette,
} from "@/lib/_core/theme";
