export const themeColors: {
  primary: { light: string; dark: string };
  background: { light: string; dark: string };
  surface: { light: string; dark: string };
  foreground: { light: string; dark: string };
  muted: { light: string; dark: string };
  border: { light: string; dark: string };
  success: { light: string; dark: string };
  warning: { light: string; dark: string };
  error: { light: string; dark: string };
};
export const accentColors: {
  red: { light: string; dark: string };
  blue: { light: string; dark: string };
  orange: { light: string; dark: string };
  yellow: { light: string; dark: string };
  purple: { light: string; dark: string };
  aurora: { light: string; dark: string };
  fusion: { light: string; dark: string };
  retro: { light: string; dark: string };
};

declare const themeConfig: {
  themeColors: typeof themeColors;
  accentColors: typeof accentColors;
};

export default themeConfig;
