// Typing an entry instead of saying it (web CaptureDock's text form; the phone opens it from the mic where there is no
// recorder, and an E2E build from its "Type" button: features/capture/Dock.tsx). The field takes the tab bar's place
// and rides on top of the keyboard; Send (or the return key) puts `{text, appId?, key}` in the outbox and closes it, so
// the card that appears above the mic is in view. Uncontrolled input: the text lives in the field, only "is it empty"
// is state (it enables Send).
import { useCallback, useRef, useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { dockBottom } from "@/features/shell/FloatingTabBar";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import {
  caretOf,
  FONTS,
  RADII,
  SPACE,
  strongFill,
  TYPE,
  useAppTheme,
  useTheme,
  useThemedStyles,
  type ThemeLook,
} from "@/ui/tokens";
import { MAX_TEXT_CHARS } from "@/store/dock";

/** The field keeps the full-width bar it always had: the dock's pill is too short and narrow to type in. */
const FIELD_HEIGHT = 64;

export const TEXT_PLACEHOLDER = "nasi lemak, five ringgit, cash";

type Props = {
  /** Sends the trimmed text; never called with an empty one. */
  onSend: (text: string) => void;
  onClose: () => void;
};

export function TextCapture({ onSend, onClose }: Props) {
  const insets = useSafeAreaInsets();
  const bottom = dockBottom(insets.bottom);
  const input = useRef<TextInput>(null);
  const text = useRef("");
  const [empty, setEmpty] = useState(true);
  const t = useTheme();
  const themed = useThemedStyles(makeThemed);
  // The send button's strong fill: the palette's near-black accent on the white page, the page's ink on the dark one
  // (where the accent would vanish), with its arrow in the ground's colour.
  const strong = strongFill(useAppTheme(), t.ink);

  const onChangeText = useCallback((next: string) => {
    text.current = next;
    const nowEmpty = next.trim() === "";
    setEmpty((was) => (was === nowEmpty ? was : nowEmpty));
  }, []);

  const send = useCallback(() => {
    const typed = text.current.trim();
    if (!typed) return;
    text.current = "";
    input.current?.clear();
    setEmpty(true);
    onSend(typed);
  }, [onSend]);

  return (
    <KeyboardStickyView
      offset={{ closed: 0, opened: bottom - SPACE.sm }}
      style={[styles.dock, { bottom }]}
      pointerEvents="box-none"
    >
      <View style={[styles.bar, themed.bar]} testID="text-capture">
        <PressableScale
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
          accessibilityHint="Stops typing an entry"
          testID="text-capture-close"
          style={styles.round}
        >
          <Icon name="close" size={18} tone="ink2" strokeWidth={1.8} />
        </PressableScale>
        <TextInput
          ref={input}
          autoFocus
          defaultValue=""
          onChangeText={onChangeText}
          onSubmitEditing={send}
          submitBehavior="submit"
          returnKeyType="send"
          enablesReturnKeyAutomatically
          maxLength={MAX_TEXT_CHARS}
          placeholder={TEXT_PLACEHOLDER}
          placeholderTextColor={t.placeholder}
          keyboardAppearance={t.keyboard}
          {...caretOf(t)}
          accessibilityLabel="Entry"
          accessibilityHint="Type what to save, then send"
          testID="text-capture-input"
          style={[styles.input, themed.input]}
        />
        <PressableScale
          onPress={send}
          disabled={empty}
          accessibilityRole="button"
          accessibilityLabel="Send"
          haptic="light"
          testID="text-capture-send"
          style={[styles.round, { backgroundColor: strong.bg }, empty && styles.sendOff]}
        >
          <Icon name="send" size={18} color={strong.ink} strokeWidth={1.8} />
        </PressableScale>
      </View>
    </KeyboardStickyView>
  );
}

const styles = StyleSheet.create({
  dock: { position: "absolute", left: SPACE.sm + SPACE.xs, right: SPACE.sm + SPACE.xs, alignItems: "center" },
  bar: {
    width: "100%",
    maxWidth: 384,
    height: FIELD_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    paddingHorizontal: SPACE.sm,
    borderRadius: RADII.pill,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1,
    minWidth: 0,
    height: 44,
    paddingHorizontal: SPACE.xs,
    fontFamily: FONTS.regular,
    fontSize: TYPE.lg,
  },
  round: {
    width: 44,
    height: 44,
    borderRadius: RADII.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  sendOff: { opacity: 0.4 },
});

// Colour only, one set per scheme (useThemedStyles): the page's colour, its hairline and its ink.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    bar: { borderColor: t.ink.line, backgroundColor: t.ink.bg },
    input: { color: t.ink.ink },
  });
