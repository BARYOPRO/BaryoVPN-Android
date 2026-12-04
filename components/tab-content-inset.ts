import { useSafeAreaInsets } from "react-native-safe-area-context";

/**
 * Extra breathing room at the end of tab content.
 * The tab bar owns its own height, while Android's navigation gesture/button
 * inset still needs to be respected by the last action in a scroll view.
 */
export function useTabContentPadding(extra = 10) {
  const insets = useSafeAreaInsets();
  return Math.max(extra, insets.bottom + extra);
}
