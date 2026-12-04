/** @type {const} */
const themeColors = {
  // Neutral violet-tinted surfaces keep every accent readable while giving the
  // default Purple experience a more intentional, premium visual identity.
  primary: { light: "#1769E0", dark: "#78AFFF" },
  background: { light: "#F7F9FC", dark: "#080D18" },
  surface: { light: "#FFFFFF", dark: "#111B2D" },
  foreground: { light: "#152238", dark: "#F7FAFF" },
  muted: { light: "#667085", dark: "#AEBBD0" },
  border: { light: "#E4EAF2", dark: "#293A55" },
  success: { light: "#167A5A", dark: "#63E6B0" },
  warning: { light: "#B54708", dark: "#FFD078" },
  error: { light: "#D92D20", dark: "#FF6B63" },
};

const accentColors = {
  red: { light: "#C62828", dark: "#FF5C5C" },
  blue: { light: "#1565C0", dark: "#75B6FF" },
  orange: { light: "#E65100", dark: "#FFB74D" },
  yellow: { light: "#F2C94C", dark: "#FFE58A" },
  purple: { light: "#7C3AED", dark: "#CBB7FF" },
  // Midnight Aurora uses an icy teal/cyan identity rather than the violet
  // family used by Purple, so the two themes remain visually distinct.
  aurora: { light: "#008F87", dark: "#58F2D5" },
  fusion: { light: "#0F766E", dark: "#5EEAD4" },
  retro: { light: "#E11D74", dark: "#FF82B2" },
};

module.exports = { themeColors, accentColors };
