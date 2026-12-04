/**
 * Baryo VPN intentionally uses React Native's standard Animated API.
 * These packages are optional Expo Router peers and are not used by the
 * application; excluding them from Android autolinking avoids the
 * Reanimated new-architecture assertion during release builds.
 */
module.exports = {
  dependencies: {
    'react-native-reanimated': {
      platforms: { android: null },
    },
    'react-native-worklets': {
      platforms: { android: null },
    },
  },
};
