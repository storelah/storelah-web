// A sheet over a scrim (`poc.html` `.sheet-up`): radius 28 at the top, a grabber, its title and ✕. It slides up over 260 ms
// and goes at once, as the prototype's does. Fields are filled, with no ring, darkening while typed in; a red ring only on
// error. The day and date fields open a wheel in place.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from "react-native";
import Animated, { FadeIn, SlideInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { dayMonth, dayWord, monthName, yearOf, type MonthDay, type Ymd } from "@storelah/shared/money/ymd";

import { Icon } from "@/ui/Icon";
import { EASE_PAGER } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, SCRIM, SECONDARY_TEXT } from "@/ui/tokens";

import { DAY_CHOICES, DAY_LABELS, dayIndex, onlyDigits, withCommas } from "./flow";
import { FLOW_TEXT, ON_BRAND } from "./parts";
import { Wheel } from "./Wheel";

export function Drawer({
  title,
  onClose,
  children,
  testID,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  testID: string;
}) {
  const { bottom } = useSafeAreaInsets();
  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={styles.root}>
        <Animated.View entering={FadeIn.duration(260)} style={StyleSheet.absoluteFill}>
          <Pressable
            style={styles.scrim}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
            testID={`${testID}-scrim`}
          />
        </Animated.View>
        <Animated.View
          entering={SlideInDown.duration(260).easing(EASE_PAGER)}
          style={[styles.sheet, { paddingBottom: Math.max(bottom, 34) }]}
          accessibilityViewIsModal
          testID={testID}
        >
          <View style={styles.grab} />
          <View style={styles.head}>
            <Text style={FLOW_TEXT.question} numberOfLines={2} accessibilityRole="header">
              {title}
            </Text>
            <PressableScale
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={styles.close}
              testID={`${testID}-close`}
            >
              <Icon name="close" size={16} tone="ink2" />
            </PressableScale>
          </View>
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.body}
            bounces={false}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** A labelled field in a sheet. */
export function Field({
  label,
  children,
  style,
}: {
  label: string;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.field, style]}>
      <Text style={styles.label}>{label}</Text>
      {children}
    </View>
  );
}

/** A filled text field: it darkens while typed in, and only an error rings it. */
export function FilledInput({ bad = false, style, ...rest }: TextInputProps & { bad?: boolean }) {
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      {...rest}
      onFocus={(e) => {
        setFocused(true);
        rest.onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        rest.onBlur?.(e);
      }}
      placeholderTextColor={COLORS.ink3}
      style={[styles.input, focused ? styles.typing : null, bad ? styles.bad : null, style]}
    />
  );
}

/** An amount in a sheet: "RM" and a big figure, digits only. */
export function AmountField({
  digits,
  onChange,
  bad = false,
  placeholder,
  testID,
}: {
  digits: string;
  onChange: (digits: string) => void;
  bad?: boolean;
  placeholder?: string;
  testID: string;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={[styles.amount, focused ? styles.typing : null, bad ? styles.bad : null]}>
      <Text style={styles.amountRm}>RM</Text>
      <TextInput
        value={withCommas(digits)}
        onChangeText={(t) => onChange(onlyDigits(t))}
        keyboardType="number-pad"
        autoComplete="off"
        accessibilityLabel="Amount in ringgit"
        placeholder={placeholder}
        placeholderTextColor={COLORS.ink3}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={styles.amountInput}
        testID={testID}
      />
    </View>
  );
}

/** A field that opens a wheel in place. */
function WheelField({
  label,
  shown,
  testID,
  children,
  chips,
  bad = false,
  icon = "chevronDown",
}: {
  label: string;
  shown: string;
  testID: string;
  children: ReactNode;
  chips?: ReactNode;
  bad?: boolean;
  icon?: "chevronDown" | "calendar";
}) {
  const [open, setOpen] = useState(false);
  return (
    <Field label={label}>
      <Pressable
        onPress={() => setOpen(!open)}
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${shown || "not set"}`}
        style={[styles.input, styles.pickField, bad ? styles.bad : null]}
        testID={testID}
      >
        <Text style={shown ? FLOW_TEXT.body : styles.placeholder}>{shown || "Pick a date"}</Text>
        <Icon name={icon} size={18} tone="ink" />
      </Pressable>
      {open ? children : null}
      {chips}
    </Field>
  );
}

/** "On": a day of the month, or the last day. */
export function DayField({
  label,
  day,
  onChange,
  testID,
}: {
  label: string;
  day: MonthDay;
  onChange: (day: MonthDay) => void;
  testID: string;
}) {
  return (
    <WheelField label={label} shown={dayWord(day)} testID={testID}>
      <Wheel
        labels={DAY_LABELS}
        start={dayIndex(day)}
        onPick={(i) => onChange(DAY_CHOICES[i])}
        label="Day of the month"
        testID={`${testID}-wheel`}
      />
    </WheelField>
  );
}

const MONTHS = Array.from({ length: 12 }, (_, i) => monthName(`2026-${String(i + 1).padStart(2, "0")}-01`).slice(0, 3));
const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** Day, month and year on three wheels, across `years` either side of `around`. */
function DateWheels({
  value,
  around,
  onChange,
  testID,
}: {
  value: Ymd | null;
  around: Ymd;
  onChange: (date: Ymd) => void;
  testID: string;
}) {
  const opening = value ?? around;
  const years = useMemo(() => Array.from({ length: 11 }, (_, i) => yearOf(around) - 5 + i), [around]);
  const [parts, setParts] = useState({
    y: yearOf(opening),
    m: Number(opening.slice(5, 7)),
    d: Number(opening.slice(8, 10)),
  });
  const change = (next: Partial<typeof parts>) => {
    const merged = { ...parts, ...next };
    setParts(merged);
    onChange(`${merged.y}-${pad(merged.m)}-${pad(Math.min(merged.d, lastDay(merged.y, merged.m)))}`);
  };
  // Opened on no date, it means the one it shows.
  useEffect(() => {
    if (!value) onChange(around);
    // Once, on opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <View style={styles.dateWheels}>
      <Wheel
        compact
        labels={Array.from({ length: 31 }, (_, i) => String(i + 1))}
        start={parts.d - 1}
        onPick={(i) => (i + 1 === parts.d ? undefined : change({ d: i + 1 }))}
        label="Day"
        testID={`${testID}-day`}
      />
      <Wheel
        compact
        labels={MONTHS}
        start={parts.m - 1}
        onPick={(i) => (i + 1 === parts.m ? undefined : change({ m: i + 1 }))}
        label="Month"
        testID={`${testID}-month`}
      />
      <Wheel
        compact
        labels={years.map(String)}
        start={Math.max(0, years.indexOf(parts.y))}
        onPick={(i) => (years[i] === parts.y ? undefined : change({ y: years[i] }))}
        label="Year"
        testID={`${testID}-year`}
      />
    </View>
  );
}

/** A date with its wheels; `ongoing` adds the chip that clears it. */
export function DateField({
  label,
  value,
  around,
  onChange,
  ongoing = false,
  bad = false,
  testID,
}: {
  label: string;
  value: Ymd | null;
  around: Ymd;
  onChange: (date: Ymd | null) => void;
  ongoing?: boolean;
  bad?: boolean;
  testID: string;
}) {
  const shown = value ? `${dayMonth(value)} ${yearOf(value)}` : "";
  return (
    <WheelField
      label={label}
      shown={shown}
      testID={testID}
      bad={bad}
      icon="calendar"
      chips={
        ongoing ? (
          <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={label}>
            <PressableScale
              onPress={() => onChange(null)}
              accessibilityRole="radio"
              accessibilityLabel="Ongoing"
              accessibilityState={{ selected: !value }}
              style={[styles.chip, !value ? styles.chipOn : null]}
              testID={`${testID}-ongoing`}
            >
              <Text style={[styles.chipWords, !value ? styles.chipWordsOn : null]}>Ongoing</Text>
            </PressableScale>
          </View>
        ) : null
      }
    >
      <DateWheels value={value} around={around} onChange={onChange} testID={testID} />
    </WheelField>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  scrim: { flex: 1, backgroundColor: SCRIM },
  sheet: {
    maxHeight: "92%",
    paddingTop: 8,
    paddingHorizontal: 16,
    gap: 14,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderCurve: "continuous",
    backgroundColor: COLORS.bg,
  },
  grab: { alignSelf: "center", width: 36, height: 5, borderRadius: 3, backgroundColor: COLORS.lineStrong },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 },
  close: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.surface2,
  },
  scroll: { flexGrow: 0 },
  body: { gap: 14 },
  field: { gap: 6 },
  label: { fontFamily: FONTS.medium, fontSize: 16, lineHeight: 22, color: COLORS.ink2 },
  input: {
    minHeight: 42,
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 10,
    fontFamily: FONTS.regular,
    fontSize: 18,
    lineHeight: 24,
    color: COLORS.ink,
    backgroundColor: COLORS.surface,
  },
  pickField: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  placeholder: { fontFamily: FONTS.regular, fontSize: 18, lineHeight: 24, color: SECONDARY_TEXT },
  typing: { backgroundColor: COLORS.surface2 },
  bad: { borderWidth: 1.5, borderColor: COLORS.over },
  amount: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: COLORS.surface,
  },
  amountRm: { fontFamily: FONTS.regular, fontSize: 18, lineHeight: 24, color: SECONDARY_TEXT },
  amountInput: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 9,
    paddingHorizontal: 10,
    fontFamily: FONTS.semibold,
    fontSize: 26,
    lineHeight: 32,
    letterSpacing: -0.5,
    color: COLORS.ink,
  },
  dateWheels: { flexDirection: "row", gap: 8 },
  chips: { flexDirection: "row", gap: 6, marginTop: 2 },
  chip: {
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.surface,
  },
  chipOn: { backgroundColor: COLORS.paper },
  chipWords: { fontFamily: FONTS.medium, fontSize: 16, lineHeight: 22, color: COLORS.ink },
  chipWordsOn: { color: ON_BRAND },
});
