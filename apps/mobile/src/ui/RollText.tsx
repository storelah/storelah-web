// A value that changed rolls only what changed (`poc.html` round 94, r94RollHTML / r94Roll, after iOS's numericText; the
// founder: no colour flash). Lined up from the right, each digit that differs slides: the old one up and out, the new one
// up from below, .55 of the type's size, 420 ms on M3's emphasized curve, 50 ms apart from the right; a new leading digit
// grows in from no width. Words with no digits (a badge's "Food" to "Transport") slide as a whole. Once it has slid the
// value is plain words again. Under Reduce Motion the value just changes.
//
// What it rolls from: `from` with the `rollKey` of the change it belongs to (a preview opened on a change it shows, once
// per key), or, with `follow`, whatever it read before (a poster's figure).
import { useEffect, useState } from "react";
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";

import { EASE_EMPHASIZED, ROLL } from "./motion";
import { Text, type TextProps } from "./Text";
import { TEXT } from "./tokens";

/** A run of characters as they were, or one place that rolls (`from` null: it grows in). */
export type RollPart =
  { kind: "same"; text: string } | { kind: "roll"; from: string | null; to: string; delay: number };

const DIGIT = /\d/;

/**
 * What rolls between `from` and `to` (r94RollHTML): the same leading words stay; the rest is lined up from the right and
 * each place that differs rolls, 50 ms after the one on its right; places only the old value had are let go. A value with
 * no digit on either side rolls as a whole.
 */
export function rollParts(from: string, to: string, stagger: number = ROLL.stagger): RollPart[] {
  if (from === to) return [{ kind: "same", text: to }];
  if (!DIGIT.test(to) || !DIGIT.test(from)) return [{ kind: "roll", from, to, delay: 0 }];
  let p = 0;
  while (p < from.length && p < to.length && from[p] === to[p] && !DIGIT.test(to[p])) p++;
  const a0 = [...from.slice(p)];
  const b0 = [...to.slice(p)];
  const n = Math.max(a0.length, b0.length);
  // Lined up from the right; a place one side lacks is null (the board pads with a space, and so dropped real ones).
  const a: (string | null)[] = [...Array<null>(n - a0.length).fill(null), ...a0];
  const b: (string | null)[] = [...Array<null>(n - b0.length).fill(null), ...b0];
  const out: RollPart[] = [];
  let k = 0;
  for (let i = n - 1; i >= 0; i--) {
    const now = b[i];
    if (now == null) continue;
    if (a[i] === now) {
      const last = out[0];
      if (last?.kind === "same") last.text = now + last.text;
      else out.unshift({ kind: "same", text: now });
      continue;
    }
    out.unshift({ kind: "roll", from: a[i], to: now, delay: stagger * k++ });
  }
  const head = to.slice(0, p);
  if (head) {
    const first = out[0];
    if (first?.kind === "same") first.text = head + first.text;
    else out.unshift({ kind: "same", text: head });
  }
  return out;
}

/** How long a roll of `parts` takes, to its last place settled (r94Roll's 420 + 50 a place + 80). */
export const rollMs = (parts: readonly RollPart[]) =>
  ROLL.ms + ROLL.stagger * Math.max(0, parts.filter((x) => x.kind === "roll").length - 1) + ROLL.settle;

export type RollTextProps = Omit<TextProps, "children"> & {
  value: string;
  /** Words before the value, in the same Text, that never roll (View info's "Priority: "). */
  lead?: string;
  /** What it read before a change it shows, rolled from once per `rollKey`. */
  from?: string | null;
  rollKey?: number | null;
  /** Rolls from whatever it read before, whenever the value changes. */
  follow?: boolean;
  /** The box of the value while it rolls (it is a row of pieces then). */
  rollStyle?: StyleProp<ViewStyle>;
};

export function RollText({ value, lead = "", from, rollKey, follow = false, rollStyle, ...text }: RollTextProps) {
  const reduced = useReducedMotion();
  const [roll, setRoll] = useState<{ from: string; key: number } | null>(null);
  // The key rolled, so a roll plays once; with `follow`, what it read last.
  const [played, setPlayed] = useState<number | null>(null);
  const [was, setWas] = useState(value);
  if (follow && value !== was) {
    setWas(value);
    if (!reduced && was) setRoll({ from: was, key: (roll?.key ?? 0) + 1 });
  } else if (!follow && rollKey != null && rollKey !== played && from != null && from !== value) {
    setPlayed(rollKey);
    if (!reduced) setRoll({ from, key: rollKey });
  }
  const parts = roll ? rollParts(roll.from, value) : null;
  const ms = parts ? rollMs(parts) : 0;
  useEffect(() => {
    if (!roll) return;
    const timer = setTimeout(() => setRoll(null), ms);
    return () => clearTimeout(timer);
  }, [roll, ms]);
  if (!parts || !roll || (parts.length === 1 && parts[0].kind === "same")) return <Text {...text}>{lead + value}</Text>;
  const shown: RollPart[] = lead ? [{ kind: "same", text: lead }, ...parts] : parts;
  const { style: textStyle, testID, numberOfLines: _lines, ...rest } = text;
  // Its place among its neighbours (flex, width, margins) goes to the row; each piece keeps only the type.
  const { box, type: style } = splitStyle(textStyle);
  // The rise is .55 of the type's size, which the variant sets unless the style does.
  const size = style.fontSize ?? TEXT[text.variant ?? "body"].fontSize ?? 17;
  return (
    <View
      key={roll.key}
      style={[styles.row, box, rollStyle]}
      accessible
      accessibilityLabel={lead + value}
      accessibilityRole="text"
      testID={testID}
    >
      {shown.map((part, i) =>
        part.kind === "same" ? (
          <Text key={i} {...rest} style={style}>
            {part.text}
          </Text>
        ) : (
          <RollPlace key={i} part={part} size={size} text={rest} style={style} />
        ),
      )}
    </View>
  );
}

const BOX_KEYS = new Set([
  "flex",
  "flexGrow",
  "flexShrink",
  "flexBasis",
  "alignSelf",
  "width",
  "minWidth",
  "maxWidth",
  "margin",
  "marginTop",
  "marginBottom",
  "marginLeft",
  "marginRight",
  "marginHorizontal",
  "marginVertical",
  "marginStart",
  "marginEnd",
]);

/** A Text's style parted into its place (for the rolling row) and its type (for each piece). */
function splitStyle(style: TextProps["style"]): { box: ViewStyle; type: TextStyle } {
  const flat = (StyleSheet.flatten(style as StyleProp<TextStyle>) ?? {}) as Record<string, unknown>;
  const box: Record<string, unknown> = {};
  const type: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(flat)) (BOX_KEYS.has(key) ? box : type)[key] = value;
  return { box: box as ViewStyle, type: type as TextStyle };
}

/** One place rolling: the old character up and out over the new one coming up; a new place grows in from no width. */
function RollPlace({
  part,
  size,
  text,
  style,
}: {
  part: Extract<RollPart, { kind: "roll" }>;
  size: number;
  text: Omit<TextProps, "children" | "style">;
  style: TextProps["style"];
}) {
  const moved = useSharedValue(0);
  const wide = useSharedValue(0);
  const tall = useSharedValue(0);
  useEffect(() => {
    moved.set(withDelay(part.delay, withTiming(1, { duration: ROLL.ms, easing: EASE_EMPHASIZED })));
    // Once: a place is drawn for one roll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const lift = size * ROLL.rise;
  const coming = useAnimatedStyle(() => ({
    opacity: moved.get(),
    transform: [{ translateY: lift * (1 - moved.get()) }],
  }));
  const going = useAnimatedStyle(() => ({
    opacity: 1 - moved.get(),
    transform: [{ translateY: -lift * moved.get() }],
  }));
  const grow = useAnimatedStyle(() => ({ width: wide.get() * moved.get(), height: tall.get() }));
  const grows = part.from == null;
  return (
    <Animated.View style={grows ? [styles.clip, grow] : null}>
      {part.from != null ? (
        // First, with no height: it lies over the new one, and the place is as wide as the wider of the two.
        <Animated.View
          style={[styles.over, going]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Text {...text} style={style}>
            {part.from}
          </Text>
        </Animated.View>
      ) : null}
      <Animated.View
        style={[grows ? styles.loose : null, coming]}
        onLayout={
          grows
            ? (e: LayoutChangeEvent) => {
                wide.set(e.nativeEvent.layout.width);
                tall.set(e.nativeEvent.layout.height);
              }
            : undefined
        }
      >
        <Text {...text} style={style}>
          {part.to}
        </Text>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", flexShrink: 1 },
  // The old character over the new one, from the place's leading edge, the place as wide as the wider (`.nt > i {
  // grid-area: 1 / 1 }`): in the flow for its width, with no height, drawn past it.
  over: { height: 0, overflow: "visible" },
  // A new place's width grows from 0 (`.nt.w`, max-width 0 to 1em, clipped); its character is laid out at its own size,
  // which the place takes once measured.
  clip: { overflow: "hidden" },
  loose: { position: "absolute", top: 0, left: 0 },
});
