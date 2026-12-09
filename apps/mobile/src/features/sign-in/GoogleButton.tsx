// Google's own sign-in button (Templates board v127 round 94, `.au-wel .pb.ggl` and `R94_GOOGLE`): the four-colour G,
// "Continue with Google", white with Google's #747775 edge, 52 tall with 12 corners, the same in both themes. Busy
// while the browser is open: a spinner where the words were, the button keeping its size.
import { ActivityIndicator, Platform, StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { FONTS, SIGN_IN } from "@/ui/tokens";

export const GOOGLE_BUTTON = { height: 52, radius: 12, ...SIGN_IN.google } as const;

/** Google's G, 20 square. */
export function GoogleG({ size = 20 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}>
      <Path
        fill={SIGN_IN.google.g.blue}
        d="M23.52 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.58-5.17 3.58-8.81z"
      />
      <Path
        fill={SIGN_IN.google.g.green}
        d="M12 24c3.24 0 5.96-1.07 7.94-2.9l-3.88-3c-1.07.72-2.45 1.15-4.06 1.15-3.13 0-5.78-2.11-6.72-4.95H1.27v3.1A12 12 0 0 0 12 24z"
      />
      <Path fill={SIGN_IN.google.g.yellow} d="M5.28 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.27a12 12 0 0 0 0 10.8l4.01-3.1z" />
      <Path
        fill={SIGN_IN.google.g.red}
        d="M12 4.75c1.76 0 3.34.61 4.59 1.8l3.44-3.44A11.98 11.98 0 0 0 1.27 6.6l4.01 3.1C6.22 6.86 8.87 4.75 12 4.75z"
      />
    </Svg>
  );
}

export const GOOGLE_LABEL = "Continue with Google";

export function GoogleButton({ onPress, busy, testID }: { onPress: () => void; busy: boolean; testID?: string }) {
  return (
    <PressableScale
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={GOOGLE_LABEL}
      accessibilityState={{ busy }}
      testID={testID}
      style={styles.button}
    >
      <View style={[styles.label, busy && styles.hidden]}>
        <GoogleG />
        <Text style={styles.words} numberOfLines={1}>
          {GOOGLE_LABEL}
        </Text>
      </View>
      {busy ? <ActivityIndicator style={StyleSheet.absoluteFill} color={GOOGLE_BUTTON.ink} /> : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  button: {
    height: GOOGLE_BUTTON.height,
    borderRadius: GOOGLE_BUTTON.radius,
    borderCurve: "continuous",
    backgroundColor: GOOGLE_BUTTON.fill,
    // `box-shadow: inset 0 0 0 1px #747775`: a 1 pt edge inside the button's size.
    borderWidth: 1,
    borderColor: GOOGLE_BUTTON.edge,
    alignItems: "center",
    justifyContent: "center",
  },
  label: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  // Google Sans, then Roboto (Android's own face), then the house face; 500 at 17/22.
  words: {
    ...Platform.select({
      android: { fontFamily: "sans-serif-medium" },
      default: { fontFamily: FONTS.medium },
    }),
    fontSize: 17,
    lineHeight: 22,
    color: GOOGLE_BUTTON.ink,
  },
  hidden: { opacity: 0 },
});
