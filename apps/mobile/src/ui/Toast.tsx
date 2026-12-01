// Toasts. One look for every toast (ToastPill, board `.toast` with round 54's 12 corners): one line of words, 500 16/22
// in the page's colour on the ink, 10 above and below and 16 at the sides, and an Undo after them when it offers one,
// fading in and out. FlowToast (features/numbers) is the app's toast with Undo; QuietToast is a quiet one in a box of
// its own.
import { useEffect } from "react";
import { AccessibilityInfo, StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import Animated from "react-native-reanimated";

import { FADE_OUT, QUICK_FADE_IN } from "./motion";
import { PressableScale } from "./Pressable";
import { Text } from "./Text";
import { FONTS, SPACE, TOAST, useSchemed } from "./tokens";

/** How long a toast stays. */
export const TOAST_MS = 2_000;

/** The toast's measures (`.toast`, `.toast .undo`). */
export const TOAST_SIZE = { radius: 12, padX: 16, padY: 10, undoGap: 12 } as const;

export type ToastPillProps = {
  message: string;
  /** Shows Undo after the words; the toast then takes touches. Without it, touches go through to what is under it. */
  onUndo?: () => void;
  /** Its place in its box (position, bottom): the caller's. */
  style?: StyleProp<ViewStyle>;
  /** False when the words were already announced, so VoiceOver doesn't find them again. */
  wordsAccessible?: boolean;
  testID?: string;
  undoTestID?: string;
};

/** The one toast look. It announces nothing itself: the toast that shows it does, once. */
export function ToastPill({ message, onUndo, style, wordsAccessible = true, testID, undoTestID }: ToastPillProps) {
  const look = useSchemed(TOAST);
  return (
    <Animated.View
      entering={QUICK_FADE_IN}
      exiting={FADE_OUT}
      pointerEvents={onUndo ? "auto" : "none"}
      style={[styles.pill, { backgroundColor: look.fill }, style]}
      testID={testID}
    >
      <Text style={[styles.words, { color: look.ink }]} numberOfLines={1} accessible={wordsAccessible}>
        {message}
      </Text>
      {onUndo ? (
        <PressableScale
          onPress={onUndo}
          feedback="opacity"
          accessibilityRole="button"
          accessibilityLabel="Undo"
          testID={undoTestID}
        >
          <Text style={[styles.undo, { color: look.undo }]}>Undo</Text>
        </PressableScale>
      ) : null}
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
  pill: {
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: TOAST_SIZE.undoGap,
    paddingVertical: TOAST_SIZE.padY,
    paddingHorizontal: TOAST_SIZE.padX,
    borderRadius: TOAST_SIZE.radius,
    borderCurve: "continuous",
  },
  words: { flexShrink: 1, fontFamily: FONTS.medium, fontSize: 16, lineHeight: 22, letterSpacing: 0 },
  undo: { fontFamily: FONTS.semibold, fontSize: 16, lineHeight: 22, letterSpacing: 0 },
  quiet: { position: "absolute", bottom: SPACE.sm },
});
