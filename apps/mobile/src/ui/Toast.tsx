// Toasts. One look for every toast (ToastPill; round 80, the founder, 1 Dec: "make the toast more professional ... not
// asking u to put colours or icons"), Sonner's default toast (emilkowalski/sonner `src/styles.css`, the shadcn toast):
// a card on the page's raised surface (TOAST: white in light, `--surface-2` in dark) with a 1 pt hairline and a soft
// shadow, 12 corners, 12 above and below and 16 at the sides; the message, 500 15/20 in ink. No blue words, no icons
// and no action: since round 88 an Undo is the undo ring (features/shell/UndoRing.tsx). As wide as the screen less its
// 16 pt gutters, 360 at most, centred in its box. It fades in and out and never takes a touch. FlowToast
// (features/numbers) is the app's toast ("Saved to …", "Not saved"); QuietToast is a quiet one in a box of its own.
import { useEffect } from "react";
import { AccessibilityInfo, StyleSheet, useWindowDimensions, type StyleProp, type ViewStyle } from "react-native";
import Animated from "react-native-reanimated";

import { FADE_OUT, QUICK_FADE_IN } from "./motion";
import { Text } from "./Text";
import { FONTS, SPACE, TOAST, useSchemed } from "./tokens";

/** How long a toast stays. */
export const TOAST_MS = 2_000;

/**
 * The toast's measures: Sonner's card (`[data-sonner-toast][data-styled='true']`) at the board's 12 corners, its padding
 * 12 by 16, its width the screen less the 16 pt gutters up to 360.
 */
export const TOAST_SIZE = {
  radius: 12,
  border: 1,
  padY: 12,
  padX: 16,
  gutter: 16,
  maxWidth: 360,
} as const;

/** The toast's width on a window `windowWidth` wide. */
export const toastWidth = (windowWidth: number): number =>
  Math.min(windowWidth - 2 * TOAST_SIZE.gutter, TOAST_SIZE.maxWidth);

export type ToastPillProps = {
  message: string;
  /** Its place in its box (position, bottom): the caller's. */
  style?: StyleProp<ViewStyle>;
  /** False when the words were already announced, so VoiceOver doesn't find them again. */
  wordsAccessible?: boolean;
  testID?: string;
};

/** The one toast look. It takes no touch and announces nothing itself: the toast that shows it does, once. */
export function ToastPill({ message, style, wordsAccessible = true, testID }: ToastPillProps) {
  const look = useSchemed(TOAST);
  const { width } = useWindowDimensions();
  return (
    <Animated.View
      entering={QUICK_FADE_IN}
      exiting={FADE_OUT}
      pointerEvents="none"
      style={[
        styles.card,
        {
          width: toastWidth(width),
          backgroundColor: look.fill,
          borderColor: look.line,
          boxShadow: look.shadow,
        },
        style,
      ]}
      testID={testID}
    >
      <Text
        style={[styles.words, { color: look.ink }]}
        numberOfLines={2}
        accessible={wordsAccessible}
        testID={testID ? `${testID}-words` : undefined}
      >
        {message}
      </Text>
    </Animated.View>
  );
}

/**
 * A quiet toast: the one look, near the bottom of its box, on its own for TOAST_MS. It carries no action
 * (04-DESIGN-SYSTEM.md: no timed UI carrying actions) and never takes a touch. VoiceOver and TalkBack hear its words
 * once, when it appears.
 */
export function QuietToast({ message, testID }: { message: string; testID?: string }) {
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
  return <ToastPill message={message} wordsAccessible={false} style={styles.quiet} testID={testID} />;
}

const styles = StyleSheet.create({
  card: {
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: TOAST_SIZE.padY,
    paddingHorizontal: TOAST_SIZE.padX,
    borderWidth: TOAST_SIZE.border,
    borderRadius: TOAST_SIZE.radius,
    borderCurve: "continuous",
  },
  words: { flex: 1, minWidth: 0, fontFamily: FONTS.medium, fontSize: 15, lineHeight: 20, letterSpacing: 0 },
  quiet: { position: "absolute", bottom: SPACE.sm },
});
