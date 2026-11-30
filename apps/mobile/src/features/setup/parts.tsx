// What the setup and change screens are made of (`poc.html` `.setup`, `.steps`, `.foot`, `.btn`, `.money-field`, `.keypad`,
// `.tally`). Each screen is one question, with its way on at the foot.
import { useId, useRef, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type StyleProp,
  type TextStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";

import { readableOn } from "@storelah/shared/theme/palettes";

import { useCurrency } from "@/lib/currency";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, SECONDARY_TEXT, TIP_SHADOW, useLook } from "@/ui/tokens";

import { boldRuns } from "./flow";

export const ON_BRAND = readableOn(COLORS.brand).ink;
const TIP_WIDTH = 240;
const TIP_MARGIN = 8;
/** The phone's reading text here (`poc.html` `.display`). */
export const FLOW_TEXT = {
  body: { fontFamily: FONTS.regular, fontSize: 18, lineHeight: 24, color: COLORS.ink },
  sub: { fontFamily: FONTS.regular, fontSize: 18, lineHeight: 24, color: COLORS.ink2 },
  strong: { fontFamily: FONTS.semibold, color: COLORS.ink },
  question: { fontFamily: FONTS.semibold, fontSize: 26, lineHeight: 32, letterSpacing: -0.48, color: COLORS.ink },
  hint: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22, color: SECONDARY_TEXT },
  bad: { fontFamily: FONTS.medium, color: COLORS.over },
} as const;

/** The round back button (`poc.html` `.glassbtn`). */
export function GlassBack({ onPress, testID = "flow-back" }: { onPress: () => void; testID?: string }) {
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Back"
      style={styles.back}
      testID={testID}
    >
      <Icon name="back" size={22} tone="ink" />
    </PressableScale>
  );
}

/** `step` of `total`: bars, as many as the flow has screens. None when it's 0. */
function Steps({ step, total }: { step: number; total: number }) {
  return (
    <View
      style={styles.steps}
      accessibilityRole="progressbar"
      accessibilityLabel={`Step ${step} of ${total}`}
      testID="flow-steps"
    >
      {Array.from({ length: total }, (_, i) => (
        <View key={i} style={[styles.bar, i < step ? styles.barOn : null]} />
      ))}
    </View>
  );
}

/** A screen of a flow: the back button and its steps, then its question, with `foot` held at the bottom. */
export function FlowScreen({
  onBack,
  step = 0,
  total = 0,
  foot,
  children,
  testID,
  scroll = false,
}: {
  onBack: () => void;
  step?: number;
  total?: number;
  foot?: ReactNode;
  children: ReactNode;
  testID: string;
  scroll?: boolean;
}) {
  const { top } = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView behavior="padding" style={[styles.screen, { paddingTop: top }]} testID={testID}>
      <View style={styles.topbar}>
        <GlassBack onPress={onBack} />
        {step > 0 ? <Steps step={step} total={total} /> : null}
      </View>
      {scroll ? (
        <ScrollView
          style={styles.fill}
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.fill, styles.body]}>{children}</View>
      )}
      {foot ? <Foot>{foot}</Foot> : null}
    </KeyboardAvoidingView>
  );
}

/** The way on, held at the bottom, the page fading out under it. */
export function Foot({ children }: { children: ReactNode }) {
  const { bottom } = useSafeAreaInsets();
  const fade = useId().replace(/:/g, "");
  return (
    <View style={[styles.foot, { paddingBottom: Math.max(bottom, 34) }]}>
      <Svg pointerEvents="none" width="100%" height={12} style={styles.fade}>
        <Defs>
          <LinearGradient id={fade} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={COLORS.bg} stopOpacity={0} />
            <Stop offset="1" stopColor={COLORS.bg} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height={12} fill={`url(#${fade})`} />
      </Svg>
      {children}
    </View>
  );
}

/** The flow's big pill (`poc.html` `.btn`): brand blue here, the paper's colour in a sheet (To-do's orange in its own). */
export function Cta({
  label,
  onPress,
  disabled = false,
  loading = false,
  testID,
  paper = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  testID: string;
  paper?: boolean;
}) {
  const look = useLook();
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      style={[styles.cta, paper ? { backgroundColor: look.paper } : null, disabled ? styles.ctaOff : null]}
      testID={testID}
    >
      {loading ? <ActivityIndicator color={ON_BRAND} /> : <Text style={styles.ctaWords}>{label}</Text>}
    </PressableScale>
  );
}

/** The question, and the line under it. */
export function Question({ title, sub }: { title: string; sub?: string }) {
  return (
    <>
      <Text style={[FLOW_TEXT.question, styles.q]} accessibilityRole="header" testID="flow-question">
        {title}
      </Text>
      {sub ? <Text style={[FLOW_TEXT.sub, styles.qs]}>{sub}</Text> : null}
    </>
  );
}

/** A step or a row that isn't there (an old link, a row changed or removed meanwhile): says so, with a way back. */
export function NotHere({ onBack }: { onBack: () => void }) {
  return (
    <FlowScreen
      onBack={onBack}
      testID="flow-not-here"
      foot={<Cta label="Go Back" onPress={onBack} testID="flow-not-here-back" />}
    >
      <Question title="This is not here any more" sub="It may have changed since. Go back and try again." />
    </FlowScreen>
  );
}

/** A hint under a field, turning red on a refusal. It keeps its line when it has nothing to say. */
export function Hint({
  text,
  bad = false,
  center = false,
  testID,
}: {
  text: string;
  bad?: boolean;
  center?: boolean;
  testID?: string;
}) {
  return (
    <Text
      style={[FLOW_TEXT.hint, styles.hint, bad ? FLOW_TEXT.bad : null, center ? styles.center : null]}
      accessibilityLiveRegion="polite"
      testID={testID}
    >
      {text}
    </Text>
  );
}

/** Words with `**` in bold, in the line's own style. */
export function BoldLine({ text, style, testID }: { text: string; style?: StyleProp<TextStyle>; testID?: string }) {
  return (
    <Text style={style} testID={testID}>
      {boldRuns(text).map((run, i) => (
        <Text key={i} style={[style, run.bold ? FLOW_TEXT.strong : null]}>
          {run.text}
        </Text>
      ))}
    </Text>
  );
}

/**
 * Words with more on tap (`poc.html` `.tip-t`, `#tip`): dotted, and a tap shows the detail in a dark bubble over them. Another
 * tap closes it.
 */
export function DottedTip({ words, tip, testID }: { words: string; tip: string; testID: string }) {
  const [shift, setShift] = useState<number | null>(null);
  const self = useRef<View>(null);
  const { width: screen } = useWindowDimensions();
  const toggle = () => {
    if (shift !== null) return setShift(null);
    setShift(0);
    // Kept on the screen when the words sit near its edge.
    self.current?.measureInWindow((x, _y, width) => {
      const left = x + width / 2 - TIP_WIDTH / 2;
      setShift(Math.max(TIP_MARGIN - left, Math.min(0, screen - TIP_MARGIN - (left + TIP_WIDTH))));
    });
  };
  return (
    <View ref={self} collapsable={false}>
      <Pressable
        onPress={toggle}
        accessibilityRole="button"
        accessibilityLabel={words}
        accessibilityHint={tip}
        testID={testID}
      >
        <Text style={[FLOW_TEXT.sub, styles.dotted]}>{words}</Text>
      </Pressable>
      {shift !== null ? (
        <View
          pointerEvents="none"
          style={[styles.bubble, { transform: [{ translateX: shift }] }]}
          testID={`${testID}-bubble`}
        >
          <Text style={styles.bubbleWords}>{tip}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** The amount, big, in its ringed field. It's typed on the number pad. */
export function MoneyField({ shown, bad, label }: { shown: string; bad: boolean; label: string }) {
  const { symbol } = useCurrency();
  return (
    <View
      style={[styles.money, bad ? styles.moneyBad : null]}
      accessible
      accessibilityLabel={`${label}, ${shown || "nothing yet"}`}
      testID="flow-money"
    >
      <Text style={styles.moneyRm} testID="flow-money-symbol">
        {symbol}
      </Text>
      <Text style={styles.moneyFigure} tabular numberOfLines={1} testID="flow-money-value">
        {shown}
      </Text>
    </View>
  );
}

const DELETE_KEY = "M20 5H9l-6 7 6 7h11a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1Zm-4 5-4 4m0-4 4 4";
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "00", "0", "del"];

/** The number pad. */
export function Keypad({ onKey }: { onKey: (key: string) => void }) {
  return (
    <View style={styles.keypad} accessibilityLabel="Number pad">
      {KEYS.map((key) => (
        <PressableScale
          key={key}
          onPress={() => onKey(key)}
          accessibilityRole="button"
          accessibilityLabel={key === "del" ? "Delete" : key}
          feedback="opacity"
          haptic="selection"
          style={styles.key}
          testID={`key-${key}`}
        >
          {key === "del" ? (
            <Svg
              width={22}
              height={22}
              viewBox="0 0 24 24"
              fill="none"
              stroke={COLORS.ink}
              strokeWidth={1.7}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <Path d={DELETE_KEY} />
            </Svg>
          ) : (
            <Text style={styles.keyWords}>{key}</Text>
          )}
        </PressableScale>
      ))}
    </View>
  );
}

export type TallyRow = { label: string; value: string; total?: boolean };

/** Figures that add up (`poc.html` `.tally`). `bad` turns the total red. */
export function Tally({ rows, bad = false, testID }: { rows: readonly TallyRow[]; bad?: boolean; testID?: string }) {
  return (
    <View style={styles.tally} testID={testID}>
      {rows.map(({ label, value, total }) => (
        <View key={label} style={[styles.tallyRow, total ? styles.tallyTotal : null]}>
          <Text style={[total ? styles.totalWords : styles.tallyLabel, total && bad ? styles.badInk : null]}>
            {label}
          </Text>
          <Text style={[total ? styles.totalWords : styles.tallyValue, total && bad ? styles.badInk : null]} tabular>
            {value}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.bg },
  fill: { flex: 1 },
  topbar: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44, paddingHorizontal: 16 },
  back: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.surface,
  },
  steps: { flex: 1, flexDirection: "row", gap: 5 },
  bar: { flex: 1, height: 4, borderRadius: 2, backgroundColor: COLORS.lineStrong },
  barOn: { backgroundColor: COLORS.brand },
  body: { gap: 16, paddingTop: 16, paddingHorizontal: 16, paddingBottom: 16 },
  bodyGrows: { flexGrow: 1 },
  foot: { paddingTop: 12, paddingHorizontal: 16, gap: 12, backgroundColor: COLORS.bg },
  fade: { position: "absolute", left: 0, right: 0, top: -12 },
  cta: { height: 52, borderRadius: 999, alignItems: "center", justifyContent: "center", backgroundColor: COLORS.brand },
  ctaOff: { opacity: 0.35 },
  ctaWords: { fontFamily: FONTS.medium, fontSize: 18, lineHeight: 24, color: ON_BRAND },
  q: { paddingTop: 8 },
  qs: { marginTop: -8 },
  hint: { minHeight: 20 },
  center: { textAlign: "center" },
  dotted: { textDecorationLine: "underline", textDecorationStyle: "dotted", textDecorationColor: COLORS.ink3 },
  bubble: {
    position: "absolute",
    bottom: "100%",
    alignSelf: "center",
    marginBottom: 8,
    width: TIP_WIDTH,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: COLORS.ink,
    boxShadow: TIP_SHADOW,
  },
  bubbleWords: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 21, color: COLORS.bg, textAlign: "center" },
  money: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: COLORS.brand,
    backgroundColor: COLORS.surface,
  },
  moneyBad: { borderColor: COLORS.over },
  moneyRm: { fontFamily: FONTS.regular, fontSize: 22, lineHeight: 28, color: SECONDARY_TEXT },
  moneyFigure: {
    flex: 1,
    minHeight: 46,
    fontFamily: FONTS.semibold,
    fontSize: 40,
    lineHeight: 46,
    letterSpacing: -0.8,
    color: COLORS.ink,
  },
  keypad: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  key: {
    flexBasis: "31%",
    flexGrow: 1,
    height: 50,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.surface,
  },
  keyWords: { fontFamily: FONTS.medium, fontSize: 22, lineHeight: 28, color: COLORS.ink },
  tally: { paddingVertical: 12, paddingHorizontal: 16, borderRadius: 20, backgroundColor: COLORS.surface, gap: 4 },
  tallyRow: { flexDirection: "row", justifyContent: "space-between", gap: 10 },
  tallyTotal: { borderTopWidth: 1, borderTopColor: COLORS.lineStrong, paddingTop: 6, marginTop: 2 },
  tallyLabel: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22, color: COLORS.ink2, flexShrink: 1 },
  tallyValue: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22, color: COLORS.ink },
  totalWords: { fontFamily: FONTS.semibold, fontSize: 18, lineHeight: 24, color: COLORS.ink },
  badInk: { color: COLORS.over },
});
