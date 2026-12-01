// The band's page dots (board v93 `.abar-dots`, round 50): one per app in the shelf's order, 6 pt, the app on show
// 16 wide and white, the others white at half; each a button named for its app that goes to its page. The first app
// page opened in a launch says it in words first, "Swipe for To-do" (the next app, else the one before), white 600
// 13/16 where the dots are, for 2.6 s; then it fades as the dots come in (`.abar-hint`). Under Reduce Motion the words
// give way to the dots with no fade, and a dot's width changes at once.
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";

import { KEEP_UNDER_REDUCE_MOTION } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, ON_PAPER, useTheme } from "@/ui/tokens";

import { hintWords, PAGE_HINT_FADE_MS, PAGE_HINT_MS, takeHint, type PageApp } from "./pages";

/** A dot (`.abar-dots i`): 6 round, 16 wide on show; 3 each side of it in a 22 high row. */
export const DOT = { size: 6, on: 16, pad: 3, row: 22 } as const;

const DOT_MS = 200;

function Dot({ on, light }: { on: boolean; light: boolean }) {
  const reduced = useReducedMotion();
  const width = useAnimatedStyle(
    () => ({ width: reduced ? (on ? DOT.on : DOT.size) : withTiming(on ? DOT.on : DOT.size, { duration: DOT_MS }) }),
    [on, reduced],
  );
  const { ink } = useTheme();
  const fill = light ? (on ? COLORS.paperInk : ON_PAPER.dot) : on ? ink.ink : ink.ink3;
  return <Animated.View style={[styles.dot, { backgroundColor: fill }, width]} />;
}

export function AppDots({
  pages,
  slug,
  onPage,
  light,
}: {
  pages: readonly PageApp[];
  slug: string;
  onPage: (slug: string) => void;
  /** On the app's colour: white dots. */
  light: boolean;
}) {
  const reduced = useReducedMotion();
  const { ink } = useTheme();
  // Taken once, as the band first draws: only the first app page of a launch says it.
  const [hint] = useState(() => {
    const words = hintWords(pages, slug);
    return words && takeHint() ? words : null;
  });
  const shown = useSharedValue(hint ? 0 : 1);
  useEffect(() => {
    if (!hint) return;
    // Kept under Reduce Motion: left to the system setting, the delay would be skipped and the words gone on the first
    // frame. There the fade is 0 ms, so the words still stand their 2.6 s and give way at once.
    shown.set(
      withDelay(
        PAGE_HINT_MS,
        withTiming(1, { duration: reduced ? 0 : PAGE_HINT_FADE_MS, reduceMotion: KEEP_UNDER_REDUCE_MOTION }),
        KEEP_UNDER_REDUCE_MOTION,
      ),
    );
  }, [hint, reduced, shown]);
  const dotsIn = useAnimatedStyle(() => ({ opacity: shown.get() }));
  const wordsOut = useAnimatedStyle(() => ({ opacity: 1 - shown.get() }));
  return (
    <View style={styles.row} testID="app-dots">
      <Animated.View style={[styles.dots, dotsIn]} accessibilityRole="tablist" accessibilityLabel="Apps">
        {pages.map((p) => {
          const on = p.slug === slug;
          return (
            <PressableScale
              key={p.slug}
              onPress={() => {
                if (!on) onPage(p.slug);
              }}
              feedback="none"
              accessibilityRole="tab"
              accessibilityLabel={p.name}
              accessibilityState={{ selected: on }}
              style={styles.hit}
              testID={`app-dot-${p.slug}`}
            >
              <Dot on={on} light={light} />
            </PressableScale>
          );
        })}
      </Animated.View>
      {hint ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.hint, wordsOut]}
          importantForAccessibility="no-hide-descendants"
        >
          <Text style={[styles.hintWords, light ? null : { color: ink.ink }]} numberOfLines={1} testID="app-swipe-hint">
            {hint}
          </Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // Centred under the name's row, its 22 pt row 2 into the row's foot (`.abar-dots`: bottom 0 of the band).
  row: { position: "absolute", left: 0, right: 0, bottom: 0, height: DOT.row, alignItems: "center" },
  dots: { flexDirection: "row", height: DOT.row },
  hit: { height: DOT.row, paddingHorizontal: DOT.pad, alignItems: "center", justifyContent: "center" },
  dot: { height: DOT.size, borderRadius: DOT.size / 2 },
  hint: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
  hintWords: { fontFamily: FONTS.semibold, fontSize: 13, lineHeight: 16, color: COLORS.paperInk },
});
