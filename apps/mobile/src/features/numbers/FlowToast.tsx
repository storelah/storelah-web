// What a change says as she lands back on the app (`poc.html` toast): one line in a dark pill over the bar, for 2.2 s.
import { useEffect } from "react";
import { AccessibilityInfo, StyleSheet } from "react-native";
import Animated from "react-native-reanimated";
import { create } from "zustand";

import { FADE_OUT, QUICK_FADE_IN } from "@/ui/motion";
import { Text } from "@/ui/Text";
import { COLORS, FONTS } from "@/ui/tokens";

const TOAST_MS = 2200;

export const useFlowToast = create<{ message: string | null; say: (message: string) => void; clear: () => void }>()(
  (set) => ({
    message: null,
    say: (message) => set({ message }),
    clear: () => set({ message: null }),
  }),
);

export function FlowToast() {
  const message = useFlowToast((s) => s.message);
  const clear = useFlowToast((s) => s.clear);
  useEffect(() => {
    if (!message) return;
    AccessibilityInfo.announceForAccessibility(message);
    const timer = setTimeout(clear, TOAST_MS);
    return () => clearTimeout(timer);
  }, [message, clear]);
  if (!message) return null;
  return (
    <Animated.View
      entering={QUICK_FADE_IN}
      exiting={FADE_OUT}
      pointerEvents="none"
      style={styles.toast}
      testID="flow-toast"
    >
      <Text style={styles.words} numberOfLines={1}>
        {message}
      </Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: "absolute",
    alignSelf: "center",
    bottom: 112,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: COLORS.ink,
  },
  words: { fontFamily: FONTS.medium, fontSize: 16, lineHeight: 22, color: COLORS.bg },
});
