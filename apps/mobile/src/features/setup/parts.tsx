// What the setup and change screens are made of (`poc.html` `.setup`, `.steps`, `.foot`, `.btn`, `.money-field`, `.keypad`,
// `.tally`). Each screen is one question, with its way on at the foot.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type StyleProp,
  type TextStyle,
} from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";

import { readableOn } from "@storelah/shared/theme/palettes";

import { useCurrency } from "@/lib/currency";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, TIP_SHADOW, useLook, useTheme, useThemedStyles, type ThemeLook } from "@/ui/tokens";

import { boldRuns } from "./flow";

export const ON_BRAND = readableOn(COLORS.brand).ink;
const TIP_WIDTH = 240;
const TIP_MARGIN = 8;
/**
 * The phone's reading text here (`poc.html` `.display`): its type only. The house Text draws `body`, `strong` and
 * `question` in the page's ink of the scheme; useFlowText() gives every role with its colour.
 */
export const FLOW_TEXT = {
  body: { fontFamily: FONTS.regular, fontSize: 18, lineHeight: 24 },
  sub: { fontFamily: FONTS.regular, fontSize: 18, lineHeight: 24 },
  strong: { fontFamily: FONTS.semibold },
  question: { fontFamily: FONTS.semibold, fontSize: 26, lineHeight: 32, letterSpacing: -0.48 },
  hint: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 },
  bad: { fontFamily: FONTS.medium },
} as const;

/** FLOW_TEXT with its colours in the scheme: `--ink`, `--ink-2` under the question, `--ink-3` hints, `--c-over`. */
const makeFlowText = (t: ThemeLook) =>
  StyleSheet.create({
    body: { ...FLOW_TEXT.body, color: t.ink.ink },
    sub: { ...FLOW_TEXT.sub, color: t.ink.ink2 },
    strong: { ...FLOW_TEXT.strong, color: t.ink.ink },
    question: { ...FLOW_TEXT.question, color: t.ink.ink },
    hint: { ...FLOW_TEXT.hint, color: t.secondaryText },
    bad: { ...FLOW_TEXT.bad, color: t.over },
  });

/** The flow's reading text, coloured for the scheme. */
export function useFlowText() {
  return useThemedStyles(makeFlowText);
}

/** The round back button (`poc.html` `.glassbtn`). */
export function GlassBack({ onPress, testID = "flow-back" }: { onPress: () => void; testID?: string }) {
  const themed = useThemedStyles(makeThemed);
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Back"
      style={[styles.back, themed.surface]}
      testID={testID}
    >
      <Icon name="back" size={22} tone="ink" />
    </PressableScale>
  );
}

/** `step` of `total`: bars, as many as the flow has screens. None when it's 0. */
function Steps({ step, total }: { step: number; total: number }) {
  const themed = useThemedStyles(makeThemed);
  return (
    <View
      style={styles.steps}
      accessibilityRole="progressbar"
      accessibilityLabel={`Step ${step} of ${total}`}
      testID="flow-steps"
    >
      {Array.from({ length: total }, (_, i) => (
        <View key={i} style={[styles.bar, i < step ? styles.barOn : themed.bar]} />
      ))}
    </View>
  );
}

/**
 * A screen of a flow: the back button and its steps, then its question, with `foot` held at the bottom. With the
 * keyboard up the foot rides on it and the question scrolls; `endInSight` then takes the scroll to its end, where a
 * screen whose fields sit last keeps its totals (the commitments' tally, the savings' share), so they stay in sight
 * above the foot rather than under it (DeleteApp's pattern).
 */
export function FlowScreen({
  onBack,
  step = 0,
  total = 0,
  foot,
  children,
  testID,
  scroll = false,
  endInSight = false,
}: {
  onBack: () => void;
  step?: number;
  total?: number;
  foot?: ReactNode;
  children: ReactNode;
  testID: string;
  scroll?: boolean;
  /** A `scroll` screen goes to its end once the keyboard is up. */
  endInSight?: boolean;
}) {
  const { top } = useSafeAreaInsets();
  const themed = useThemedStyles(makeThemed);
  const page = useRef<ScrollView>(null);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (!scroll || !endInSight) return;
    const sub = Keyboard.addListener("keyboardDidShow", () => page.current?.scrollToEnd({ animated: !reduced }));
    return () => sub.remove();
  }, [scroll, endInSight, reduced]);
  return (
    <KeyboardAvoidingView behavior="padding" style={[styles.screen, themed.page, { paddingTop: top }]} testID={testID}>
      <View style={styles.topbar}>
        <GlassBack onPress={onBack} />
        {step > 0 ? <Steps step={step} total={total} /> : null}
      </View>
      {scroll ? (
        <ScrollView
          ref={page}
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
  const t = useTheme();
  return (
    <View style={[styles.foot, { backgroundColor: t.ink.bg, paddingBottom: Math.max(bottom, 34) }]}>
      <Svg pointerEvents="none" width="100%" height={12} style={styles.fade}>
        <Defs>
          <LinearGradient id={fade} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={t.ink.bg} stopOpacity={0} />
            <Stop offset="1" stopColor={t.ink.bg} stopOpacity={1} />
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
  const flow = useFlowText();
  return (
    <>
      <Text style={[flow.question, styles.q]} accessibilityRole="header" testID="flow-question">
        {title}
      </Text>
      {sub ? <Text style={[flow.sub, styles.qs]}>{sub}</Text> : null}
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
  const flow = useFlowText();
  return (
    <Text
      style={[flow.hint, styles.hint, bad ? flow.bad : null, center ? styles.center : null]}
      accessibilityLiveRegion="polite"
      testID={testID}
    >
      {text}
    </Text>
  );
}

/** Words with `**` in bold, in the line's own style. */
export function BoldLine({ text, style, testID }: { text: string; style?: StyleProp<TextStyle>; testID?: string }) {
  const flow = useFlowText();
  return (
    <Text style={style} testID={testID}>
      {boldRuns(text).map((run, i) => (
        <Text key={i} style={[style, run.bold ? flow.strong : null]}>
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
  const flow = useFlowText();
  const themed = useThemedStyles(makeThemed);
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
        <Text style={[flow.sub, styles.dotted, themed.dotted]}>{words}</Text>
      </Pressable>
      {shift !== null ? (
        <View
          pointerEvents="none"
          style={[styles.bubble, themed.bubble, { transform: [{ translateX: shift }] }]}
          testID={`${testID}-bubble`}
        >
          <Text style={[styles.bubbleWords, themed.bubbleWords]}>{tip}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** The amount, big, in its ringed field. It's typed on the number pad. */
export function MoneyField({ shown, bad, label }: { shown: string; bad: boolean; label: string }) {
  const { symbol } = useCurrency();
  const themed = useThemedStyles(makeThemed);
  return (
    <View
      style={[styles.money, themed.surface, bad ? themed.moneyBad : null]}
      accessible
      accessibilityLabel={`${label}, ${shown || "nothing yet"}`}
      testID="flow-money"
    >
      <Text style={[styles.moneyRm, themed.secondary]} testID="flow-money-symbol">
        {symbol}
      </Text>
      <Text style={[styles.moneyFigure, themed.ink]} tabular numberOfLines={1} testID="flow-money-value">
        {shown}
      </Text>
    </View>
  );
}

const DELETE_KEY = "M20 5H9l-6 7 6 7h11a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1Zm-4 5-4 4m0-4 4 4";
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "00", "0", "del"];

/** The number pad. */
export function Keypad({ onKey }: { onKey: (key: string) => void }) {
  const t = useTheme();
  const themed = useThemedStyles(makeThemed);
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
          style={[styles.key, themed.surface]}
          testID={`key-${key}`}
        >
          {key === "del" ? (
            <Svg
              width={22}
              height={22}
              viewBox="0 0 24 24"
              fill="none"
              stroke={t.ink.ink}
              strokeWidth={1.7}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <Path d={DELETE_KEY} />
            </Svg>
          ) : (
            <Text style={[styles.keyWords, themed.ink]}>{key}</Text>
          )}
        </PressableScale>
      ))}
    </View>
  );
}

export type TallyRow = { label: string; value: string; total?: boolean };

/** Figures that add up (`poc.html` `.tally`). `bad` turns the total red. */
export function Tally({ rows, bad = false, testID }: { rows: readonly TallyRow[]; bad?: boolean; testID?: string }) {
  const themed = useThemedStyles(makeThemed);
  return (
    <View style={[styles.tally, themed.surface]} testID={testID}>
      {rows.map(({ label, value, total }) => (
        <View key={label} style={[styles.tallyRow, total ? [styles.tallyTotal, themed.tallyTotal] : null]}>
          <Text
            style={[
              total ? [styles.totalWords, themed.ink] : [styles.tallyLabel, themed.ink2],
              total && bad ? themed.bad : null,
            ]}
          >
            {label}
          </Text>
          <Text
            style={[
              total ? [styles.totalWords, themed.ink] : [styles.tallyValue, themed.ink],
              total && bad ? themed.bad : null,
            ]}
            tabular
          >
            {value}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  fill: { flex: 1 },
  topbar: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44, paddingHorizontal: 16 },
  back: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  steps: { flex: 1, flexDirection: "row", gap: 5 },
  bar: { flex: 1, height: 4, borderRadius: 2 },
  barOn: { backgroundColor: COLORS.brand },
  body: { gap: 16, paddingTop: 16, paddingHorizontal: 16, paddingBottom: 16 },
  bodyGrows: { flexGrow: 1 },
  foot: { paddingTop: 12, paddingHorizontal: 16, gap: 12 },
  fade: { position: "absolute", left: 0, right: 0, top: -12 },
  cta: { height: 52, borderRadius: 999, alignItems: "center", justifyContent: "center", backgroundColor: COLORS.brand },
  ctaOff: { opacity: 0.35 },
  ctaWords: { fontFamily: FONTS.medium, fontSize: 18, lineHeight: 24, color: ON_BRAND },
  q: { paddingTop: 8 },
  qs: { marginTop: -8 },
  hint: { minHeight: 20 },
  center: { textAlign: "center" },
  dotted: { textDecorationLine: "underline", textDecorationStyle: "dotted" },
  bubble: {
    position: "absolute",
    bottom: "100%",
    alignSelf: "center",
    marginBottom: 8,
    width: TIP_WIDTH,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
    boxShadow: TIP_SHADOW,
  },
  bubbleWords: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 21, textAlign: "center" },
  money: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: COLORS.brand,
  },
  moneyRm: { fontFamily: FONTS.regular, fontSize: 22, lineHeight: 28 },
  moneyFigure: {
    flex: 1,
    minHeight: 46,
    fontFamily: FONTS.semibold,
    fontSize: 40,
    lineHeight: 46,
    letterSpacing: -0.8,
  },
  keypad: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  key: {
    flexBasis: "31%",
    flexGrow: 1,
    height: 50,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  keyWords: { fontFamily: FONTS.medium, fontSize: 22, lineHeight: 28 },
  tally: { paddingVertical: 12, paddingHorizontal: 16, borderRadius: 20, gap: 4 },
  tallyRow: { flexDirection: "row", justifyContent: "space-between", gap: 10 },
  tallyTotal: { borderTopWidth: 1, paddingTop: 6, marginTop: 2 },
  tallyLabel: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22, flexShrink: 1 },
  tallyValue: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 },
  totalWords: { fontFamily: FONTS.semibold, fontSize: 18, lineHeight: 24 },
});

// Colour only, one set per scheme (useThemedStyles): the page, its `--surface` greys (the back button, the money field,
// the keys, the tally), the steps' `--line-strong`, the inks, `--c-over`, and the tip's bubble in the ink with the page's
// colour for its words (`#tip`), so it turns light in dark.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    page: { backgroundColor: t.ink.bg },
    surface: { backgroundColor: t.ink.surface },
    bar: { backgroundColor: t.ink.lineStrong },
    tallyTotal: { borderTopColor: t.ink.lineStrong },
    ink: { color: t.ink.ink },
    ink2: { color: t.ink.ink2 },
    secondary: { color: t.secondaryText },
    bad: { color: t.over },
    moneyBad: { borderColor: t.over },
    dotted: { textDecorationColor: t.ink.ink3 },
    bubble: { backgroundColor: t.ink.ink },
    bubbleWords: { color: t.ink.bg },
  });
