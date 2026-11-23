// What a change says as she lands back on the app (`poc.html` toast): one line in a dark pill over the bar, for 2.2 s, or
// 4 s when it offers Undo.
import { useEffect } from "react";
import { AccessibilityInfo, StyleSheet } from "react-native";
import Animated from "react-native-reanimated";
import { create } from "zustand";

import { FADE_OUT, QUICK_FADE_IN } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, TOAST_ACCENT } from "@/ui/tokens";

const TOAST_MS = 2200;
export const UNDO_MS = 4000;

export const useFlowToast = create<{
  message: string | null;
  undo: (() => void) | null;
  say: (message: string, undo?: () => void) => void;
  clear: () => void;
}>()((set) => ({
  message: null,
  undo: null,
  say: (message, undo) => set({ message, undo: undo ?? null }),
  clear: () => set({ message: null, undo: null }),
}));

/**
 * The toast. `announce: false` for a second one drawn over a sheet (a row's preview), so VoiceOver hears it once, from
 * the page's.
 */
export function FlowToast({ announce = true }: { announce?: boolean } = {}) {
  const message = useFlowToast((s) => s.message);
  const undo = useFlowToast((s) => s.undo);
  const clear = useFlowToast((s) => s.clear);
  useEffect(() => {
    if (!message) return;
    if (announce) AccessibilityInfo.announceForAccessibility(message);
    const timer = setTimeout(clear, undo ? UNDO_MS : TOAST_MS);
    return () => clearTimeout(timer);
  }, [message, undo, clear, announce]);
  if (!message) return null;
  return (
    <Animated.View
      entering={QUICK_FADE_IN}
      exiting={FADE_OUT}
      pointerEvents={undo ? "auto" : "none"}
      style={styles.toast}
      testID="flow-toast"
    >
      <Text style={styles.words} numberOfLines={1}>
        {message}
      </Text>
      {undo ? (
        <PressableScale
          onPress={() => {
            undo();
            clear();
          }}
          feedback="opacity"
          accessibilityRole="button"
          accessibilityLabel="Undo"
          testID="flow-toast-undo"
        >
          <Text style={styles.undo}>Undo</Text>
        </PressableScale>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: "absolute",
    alignSelf: "center",
    bottom: 112,
    flexDirection: "row",
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: COLORS.ink,
  },
  words: { fontFamily: FONTS.medium, fontSize: 16, lineHeight: 22, color: COLORS.bg },
  undo: { fontFamily: FONTS.semibold, fontSize: 16, lineHeight: 22, color: TOAST_ACCENT },
});
