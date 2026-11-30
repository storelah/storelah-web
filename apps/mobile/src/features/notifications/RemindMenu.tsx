// Later's reminder times (moved from Home's old Messages sheet): a pull-down menu by the Later button, three choices and
// no title (HIG pull-down buttons). A pick hides the reminder for that long (store/up-next.ts); the list says so in its
// toast, with Undo.
import { BlurView } from "expo-blur";
import { Pressable, StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";

import { REMIND_CHOICES } from "@storelah/shared/notify/up-next";

import { FloatingLayer, type WindowRect } from "@/ui/Menu";
import { QUICK_FADE_IN } from "@/ui/motion";
import { Text } from "@/ui/Text";
import { FONTS, UP_NEXT_DARK, useUpNextInk } from "@/ui/tokens";

export function RemindMenu({
  anchor,
  onPick,
  onClose,
}: {
  anchor: WindowRect | null;
  onPick: (label: string, minutes: number) => void;
  onClose: () => void;
}) {
  const ink = useUpNextInk();
  return (
    <FloatingLayer anchor={anchor} align="start" onClose={onClose} backdropTestID="remind-menu-backdrop">
      <Animated.View
        entering={QUICK_FADE_IN}
        accessibilityRole="menu"
        accessibilityLabel="Remind me in"
        accessibilityViewIsModal
        onAccessibilityEscape={onClose}
        style={[styles.menu, { boxShadow: ink.menuShadow }]}
        testID="remind-menu"
      >
        <BlurView intensity={30} tint={ink === UP_NEXT_DARK ? "dark" : "light"} style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: ink.menu }]} />
        {REMIND_CHOICES.map((c) => (
          <Pressable
            key={c.minutes}
            onPress={() => onPick(c.label, c.minutes)}
            accessibilityRole="menuitem"
            accessibilityLabel={c.label}
            style={({ pressed }) => [styles.row, pressed ? { backgroundColor: ink.button } : null]}
            testID={`remind-${c.minutes}`}
          >
            <Text style={[styles.words, { color: ink.ink }]}>{c.label}</Text>
          </Pressable>
        ))}
      </Animated.View>
    </FloatingLayer>
  );
}

/** Measures `at` in the window, for the menu to open by it. */
export function anchorOf(at: View | null, then: (rect: WindowRect) => void) {
  at?.measureInWindow((x, y, width, height) => then({ x, y, width, height }));
}

const styles = StyleSheet.create({
  menu: { width: 200, padding: 6, borderRadius: 18, borderCurve: "continuous", overflow: "hidden" },
  row: { height: 44, paddingHorizontal: 12, borderRadius: 12, justifyContent: "center" },
  words: { fontFamily: FONTS.regular, fontSize: 17, lineHeight: 22 },
});
