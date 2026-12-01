// The wheel (`poc.html` wheel, `.wheel-wrap`): a snapping list of 44 pt rows, the middle one picked, on a tinted band that
// fades out top and bottom. Its choice is reported as it turns to another row, never for the row it opens on.
import { useId, useRef, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

import { haptic } from "@/ui/haptics";
import { Text } from "@/ui/Text";
import { FONTS, useTheme, useThemedStyles, type ThemeLook } from "@/ui/tokens";

export const WHEEL_ROW = 44;
const VISIBLE = 5;
const PAD = WHEEL_ROW * ((VISIBLE - 1) / 2);

/** The row a scroll offset rests on. */
export const wheelIndex = (offset: number, count: number): number =>
  Math.max(0, Math.min(count - 1, Math.round(offset / WHEEL_ROW)));

export function Wheel({
  labels,
  start,
  onPick,
  label,
  testID,
  compact = false,
}: {
  labels: readonly string[];
  start: number;
  onPick: (index: number) => void;
  label: string;
  testID: string;
  /** Beside other wheels: no side margins. */
  compact?: boolean;
}) {
  const list = useRef<ScrollView>(null);
  const [at, setAt] = useState(start);
  const shown = useRef(start);
  const fade = useId().replace(/:/g, "");
  const t = useTheme();
  const themed = useThemedStyles(makeThemed);

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const index = wheelIndex(e.nativeEvent.contentOffset.y, labels.length);
    if (index === shown.current) return;
    shown.current = index;
    setAt(index);
    haptic.selection();
    onPick(index);
  };
  const go = (index: number) => list.current?.scrollTo({ y: index * WHEEL_ROW, animated: true });

  return (
    <View
      style={[styles.wrap, compact ? styles.compact : null]}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: labels[at] }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={({ nativeEvent }) =>
        go(Math.max(0, Math.min(labels.length - 1, at + (nativeEvent.actionName === "increment" ? 1 : -1))))
      }
      testID={testID}
    >
      <View style={[styles.band, themed.band]} />
      <ScrollView
        ref={list}
        style={styles.list}
        contentContainerStyle={styles.rows}
        contentOffset={{ x: 0, y: start * WHEEL_ROW }}
        showsVerticalScrollIndicator={false}
        snapToInterval={WHEEL_ROW}
        decelerationRate="fast"
        scrollsToTop={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        testID={`${testID}-list`}
      >
        {labels.map((word, i) => (
          <Pressable
            key={word}
            onPress={() => go(i)}
            style={styles.row}
            testID={`${testID}-${i}`}
            accessibilityElementsHidden
          >
            <Text style={i === at ? [styles.on, themed.on] : [styles.off, themed.off]} numberOfLines={1} tabular>
              {word}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
      <Svg pointerEvents="none" width="100%" height="100%" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={fade} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={t.ink.bg} stopOpacity={1} />
            <Stop offset="0.34" stopColor={t.ink.bg} stopOpacity={0} />
            <Stop offset="0.66" stopColor={t.ink.bg} stopOpacity={0} />
            <Stop offset="1" stopColor={t.ink.bg} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${fade})`} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { height: WHEEL_ROW * VISIBLE, marginTop: 4, marginHorizontal: 24 },
  compact: { flex: 1, marginHorizontal: 0, minWidth: 0 },
  band: {
    position: "absolute",
    left: 0,
    right: 0,
    top: PAD,
    height: WHEEL_ROW,
    borderRadius: 12,
  },
  list: { flex: 1 },
  rows: { paddingVertical: PAD },
  row: { height: WHEEL_ROW, alignItems: "center", justifyContent: "center" },
  off: { fontFamily: FONTS.regular, fontSize: 20, lineHeight: 26 },
  on: { fontFamily: FONTS.semibold, fontSize: 24, lineHeight: 30 },
});

// Colour only, one set per scheme (useThemedStyles): the band in `--brand-tint`, the picked row in `--brand-ink`, the
// others in `--ink-3`; the fade above runs into the page's `--bg`.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    band: { backgroundColor: t.brandTint },
    off: { color: t.secondaryText },
    on: { color: t.brandInk },
  });
