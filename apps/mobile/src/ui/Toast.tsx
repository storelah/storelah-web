// Toasts. One look for every toast (ToastPill; round 80, the founder, 1 Dec: "make the toast more professional ... not
// asking u to put colours or icons"), Sonner's default toast (emilkowalski/sonner `src/styles.css`, the shadcn toast):
// a card on the page's raised surface (TOAST: white in light, `--surface-2` in dark) with a 1 pt hairline and a soft
// shadow, 12 corners, 12 above and below and 16 at the sides; the message on the left, 500 15/20 in ink; its action,
// when it offers one, on the right as a small filled pill in ink with the page's colour for words (Sonner's
// `[data-button]`, at 600 14/20, 32 tall, 8 corners). No blue words and no icons. As wide as the screen less its 16 pt
// gutters, 360 at most, centred in its box. It fades in and out. FlowToast (features/numbers) is the app's toast with
// Undo ("Done · Undo", "Changed · Undo", "Saved to …", "Not saved"); QuietToast is a quiet one in a box of its own.
import { useEffect } from "react";
import { AccessibilityInfo, StyleSheet, useWindowDimensions, type StyleProp, type ViewStyle } from "react-native";
import Animated from "react-native-reanimated";

import { FADE_OUT, QUICK_FADE_IN } from "./motion";
import { PressableScale } from "./Pressable";
import { Text } from "./Text";
import { FONTS, SPACE, TOAST, useSchemed } from "./tokens";

/** How long a toast stays. */
export const TOAST_MS = 2_000;

/**
 * The toast's measures: Sonner's card (`[data-sonner-toast][data-styled='true']`) at the board's 12 corners, its padding
 * 12 by 16 (12 at the action's side, so the pill sits 12 in all round), its width the screen less the 16 pt gutters up
 * to 360; and its action (`[data-button]`), 32 tall, 12 at the sides, 8 corners (PressableScale grows its target to 44).
 */
export const TOAST_SIZE = {
  radius: 12,
  border: 1,
  padY: 12,
  padX: 16,
  padEnd: 12,
  gap: 12,
  gutter: 16,
  maxWidth: 360,
  action: { height: 32, padX: 12, radius: 8 },
} as const;

/** The toast's width on a window `windowWidth` wide. */
export const toastWidth = (windowWidth: number): number =>
  Math.min(windowWidth - 2 * TOAST_SIZE.gutter, TOAST_SIZE.maxWidth);

export type ToastPillProps = {
  message: string;
  /** Shows Undo on the right; the toast then takes touches. Without it, touches go through to what is under it. */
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
  const { width } = useWindowDimensions();
  return (
    <Animated.View
      entering={QUICK_FADE_IN}
      exiting={FADE_OUT}
      pointerEvents={onUndo ? "auto" : "none"}
      style={[
        styles.card,
        onUndo ? styles.cardWithAction : null,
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
      {onUndo ? (
        <PressableScale
          onPress={onUndo}
          accessibilityRole="button"
          accessibilityLabel="Undo"
          style={[styles.action, { backgroundColor: look.action }]}
          testID={undoTestID}
        >
          <Text style={[styles.actionWords, { color: look.actionInk }]}>Undo</Text>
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
  card: {
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: TOAST_SIZE.gap,
    paddingVertical: TOAST_SIZE.padY,
    paddingHorizontal: TOAST_SIZE.padX,
    borderWidth: TOAST_SIZE.border,
    borderRadius: TOAST_SIZE.radius,
    borderCurve: "continuous",
  },
  cardWithAction: { paddingRight: TOAST_SIZE.padEnd },
  words: { flex: 1, minWidth: 0, fontFamily: FONTS.medium, fontSize: 15, lineHeight: 20, letterSpacing: 0 },
  action: {
    height: TOAST_SIZE.action.height,
    paddingHorizontal: TOAST_SIZE.action.padX,
    borderRadius: TOAST_SIZE.action.radius,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  actionWords: { fontFamily: FONTS.semibold, fontSize: 14, lineHeight: 20, letterSpacing: 0 },
  quiet: { position: "absolute", bottom: SPACE.sm },
});
