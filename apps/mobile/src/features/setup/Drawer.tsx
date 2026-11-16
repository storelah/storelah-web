// A sheet over a scrim (`poc.html` `.sheet-up`): radius 28 at the top, a grabber, its title and ✕. It slides up over 260 ms
// and goes at once, as the prototype's does. A sheet that only explains (`.sheet-up.read`) sits wider, its title smaller,
// with a line under it. Fields are filled, with no ring, darkening while typed in; a red ring only on error. The day,
// date and time fields open a wheel in place.
//
// A sheet whose content changes in place (a row's preview turning into its edit form and back, `poc.html` v70) is one
// DrawerShell, which slides up once: a Drawer drawn inside it is only its content, so nothing slides again or flashes.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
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

import { clockTime } from "@storelah/shared/format";
import { dayMonth, dayWord, monthName, yearOf, type MonthDay, type Ymd } from "@storelah/shared/money/ymd";

import { Icon } from "@/ui/Icon";
import { EASE_PAGER } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, SCRIM, SECONDARY_TEXT, useLook } from "@/ui/tokens";

import { amountText, DAY_CHOICES, DAY_LABELS, dayIndex, withCommas, yearChoices } from "./flow";
import { FLOW_TEXT, ON_BRAND } from "./parts";
import { Wheel } from "./Wheel";

/** Whether a Drawer is drawn inside a DrawerShell that is already up. */
const InShell = createContext(false);

/**
 * The sheet itself, over its scrim: it slides up once, and its content (a Drawer's, or a row's preview) can change in
 * place. The scrim closes it; whatever is drawn in it brings its own padding.
 */
export function DrawerShell({
  onClose,
  children,
  testID,
}: {
  /** The scrim's: the dimmed background always closes the whole sheet. */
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
          <InShell.Provider value>{children}</InShell.Provider>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function Drawer({
  title,
  sub,
  onClose,
  children,
  closes = true,
  closeLabel,
  read = false,
  foot,
  testID,
}: {
  title: string;
  /** A line under the title: a pay month's dates. */
  sub?: string;
  onClose: () => void;
  children: ReactNode;
  /** Its ✕. Connect Claude has its own way out, so it has none. */
  closes?: boolean;
  /** What its ✕ says when it goes back rather than closing: an edit form opened from a row's preview. */
  closeLabel?: string;
  /** Only explains, with nothing to fill in: the reasoning behind a figure, a pay month's figures. */
  read?: boolean;
  /**
   * Under the form, outside its scroll: a form's Save (and Delete). With the keyboard up the sheet is cut to the room
   * above it, and the form scrolls while these stay in sight. At rest they sit where the form's last children would.
   */
  foot?: ReactNode;
  testID: string;
}) {
  const inShell = useContext(InShell);
  const content = (
    <View style={[styles.content, read ? styles.reading : null]} testID={inShell ? testID : undefined}>
      <View style={styles.grab} />
      <View style={styles.head}>
        <View style={styles.heading}>
          <Text
            style={[FLOW_TEXT.question, read ? styles.readTitle : null]}
            numberOfLines={2}
            accessibilityRole="header"
          >
            {title}
          </Text>
          {sub ? <Text style={styles.sub}>{sub}</Text> : null}
        </View>
        {closes ? (
          <PressableScale
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={closeLabel ?? "Close"}
            style={styles.close}
            testID={`${testID}-close`}
          >
            <Icon name="close" size={16} tone="ink2" />
          </PressableScale>
        ) : null}
      </View>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.body}
        bounces={false}
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </ScrollView>
      {foot ? <View style={styles.body}>{foot}</View> : null}
    </View>
  );
  // Inside a shell already up, the content alone: the sheet stays where it is.
  if (inShell) return content;
  return (
    <DrawerShell onClose={onClose} testID={testID}>
      {content}
    </DrawerShell>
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

/** How long a sheet slides up: a field that starts typed in waits this long, or the sheet doesn't rise over the keyboard. */
const SLIDE_MS = 260;

/**
 * A filled text field: it darkens while typed in, and only an error rings it. `autoFocus` waits for the sheet to arrive,
 * as a keyboard asked for while a Modal is still appearing leaves the sheet under it.
 */
export function FilledInput({ bad = false, style, autoFocus = false, ...rest }: TextInputProps & { bad?: boolean }) {
  const [focused, setFocused] = useState(false);
  const input = useRef<TextInput>(null);
  useEffect(() => {
    if (!autoFocus) return;
    const t = setTimeout(() => input.current?.focus(), SLIDE_MS);
    return () => clearTimeout(t);
    // Once, on opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <TextInput
      {...rest}
      ref={input}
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

/** A read-only value in a sheet: like a field, in quieter text (`poc.html` `.ro`). */
export function ReadOnlyField({ label, value, testID }: { label: string; value: string; testID?: string }) {
  return (
    <Field label={label}>
      <View style={styles.input} accessible accessibilityLabel={`${label}, ${value}`} testID={testID}>
        <Text style={styles.readOnly}>{value}</Text>
      </View>
    </Field>
  );
}

/** One choice of a few, on chips. */
export function ChipField({
  label,
  options,
  value,
  onChange,
  testID,
}: {
  label: string;
  options: readonly { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
  testID: string;
}) {
  const look = useLook();
  return (
    <Field label={label}>
      <View style={styles.chipRows} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {options.map(({ value: key, label: word }) => {
          const on = key === value;
          return (
            <PressableScale
              key={key}
              onPress={() => onChange(key)}
              accessibilityRole="radio"
              accessibilityLabel={word}
              accessibilityState={{ selected: on }}
              style={[styles.chip, on ? [styles.chipOn, { backgroundColor: look.paper }] : null]}
              testID={`${testID}-${key}`}
            >
              <Text style={[styles.chipWords, on ? styles.chipWordsOn : null]}>{word}</Text>
            </PressableScale>
          );
        })}
      </View>
    </Field>
  );
}

/** A sheet's red Delete (`poc.html` `.btn-del`). */
export function DeleteWord({
  onPress,
  disabled = false,
  testID,
}: {
  onPress: () => void;
  disabled?: boolean;
  testID: string;
}) {
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      feedback="opacity"
      accessibilityRole="button"
      accessibilityLabel="Delete"
      style={styles.deleteWord}
      testID={testID}
    >
      <Text style={styles.deleteWords}>Delete</Text>
    </PressableScale>
  );
}

/** An amount in a sheet: "RM" and a big figure, digits only unless `decimal`. */
export function AmountField({
  digits,
  onChange,
  bad = false,
  placeholder,
  decimal = false,
  testID,
}: {
  digits: string;
  onChange: (digits: string) => void;
  bad?: boolean;
  placeholder?: string;
  decimal?: boolean;
  testID: string;
}) {
  const [focused, setFocused] = useState(false);
  const [whole, cents] = digits.split(".");
  return (
    <View style={[styles.amount, focused ? styles.typing : null, bad ? styles.bad : null]}>
      <Text style={styles.amountRm}>RM</Text>
      <TextInput
        value={`${withCommas(whole)}${cents === undefined ? "" : `.${cents}`}`}
        onChangeText={(t) => onChange(amountText(t, decimal))}
        keyboardType={decimal ? "decimal-pad" : "number-pad"}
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
  // From the date it opens on, so the list doesn't move under the wheel as it turns.
  const [years] = useState(() => yearChoices(around, value));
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
        start={years.indexOf(parts.y)}
        onPick={(i) => (years[i] === parts.y ? undefined : change({ y: years[i] }))}
        label="Year"
        testID={`${testID}-year`}
      />
    </View>
  );
}

const HOURS = Array.from({ length: 12 }, (_, i) => String(i + 1));
const MINUTES = Array.from({ length: 12 }, (_, i) => pad(i * 5));
const HALVES = ["am", "pm"];
/** What a time wheel opens on with no time yet. */
const OPENING_TIME = "09:00";

/** A wall-clock "HH:MM" on an hour, a five-minute and an am or pm wheel. */
function TimeWheels({
  value,
  onChange,
  testID,
}: {
  value: string | null;
  onChange: (time: string) => void;
  testID: string;
}) {
  const [h, m] = (value ?? OPENING_TIME).split(":").map(Number);
  const [parts, setParts] = useState({ h: h % 12 || 12, m: Math.min(55, Math.round(m / 5) * 5), pm: h >= 12 });
  const change = (next: Partial<typeof parts>) => {
    const merged = { ...parts, ...next };
    setParts(merged);
    onChange(`${pad((merged.h % 12) + (merged.pm ? 12 : 0))}:${pad(merged.m)}`);
  };
  // Opened on no time, it means the one it shows.
  useEffect(() => {
    if (!value) onChange(OPENING_TIME);
    // Once, on opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <View style={styles.dateWheels}>
      <Wheel
        compact
        labels={HOURS}
        start={parts.h - 1}
        onPick={(i) => change({ h: i + 1 })}
        label="Hour"
        testID={`${testID}-hour`}
      />
      <Wheel
        compact
        labels={MINUTES}
        start={parts.m / 5}
        onPick={(i) => change({ m: i * 5 })}
        label="Minutes"
        testID={`${testID}-minute`}
      />
      <Wheel
        compact
        labels={HALVES}
        start={parts.pm ? 1 : 0}
        onPick={(i) => change({ pm: i === 1 })}
        label="Morning or afternoon"
        testID={`${testID}-half`}
      />
    </View>
  );
}

/**
 * When: a day and a time side by side, each opening its wheels under them, and a "No date" chip that clears both
 * (`poc.html` tdSheet `.when`). Either may stay empty.
 */
export function WhenField({
  label,
  date,
  time,
  around,
  onChange,
  testID,
}: {
  label: string;
  date: Ymd | null;
  time: string | null;
  around: Ymd;
  onChange: (next: { date: Ymd | null; time: string | null }) => void;
  testID: string;
}) {
  const look = useLook();
  const [open, setOpen] = useState<"date" | "time" | null>(null);
  const none = !date && !time;
  const box = (which: "date" | "time", shown: string, placeholder: string, icon: "calendar" | "clock") => (
    <Pressable
      onPress={() => setOpen(open === which ? null : which)}
      accessibilityRole="button"
      accessibilityLabel={`${placeholder}, ${shown || "not set"}`}
      accessibilityState={{ expanded: open === which }}
      style={[styles.input, styles.pickField, which === "date" ? styles.whenDate : styles.whenTime]}
      testID={`${testID}-${which}`}
    >
      <Text style={shown ? FLOW_TEXT.body : styles.placeholder} numberOfLines={1}>
        {shown || placeholder}
      </Text>
      <Icon name={icon} size={18} tone="ink" />
    </Pressable>
  );
  return (
    <Field label={label}>
      <View style={styles.when}>
        {box("date", date ? `${dayMonth(date)} ${yearOf(date)}` : "", "Date", "calendar")}
        {box("time", time ? clockTime(time) : "", "Time", "clock")}
      </View>
      {open === "date" ? (
        <DateWheels
          value={date}
          around={around}
          onChange={(next) => onChange({ date: next, time })}
          testID={`${testID}-date`}
        />
      ) : null}
      {open === "time" ? (
        <TimeWheels value={time} onChange={(next) => onChange({ date, time: next })} testID={`${testID}-time`} />
      ) : null}
      <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={label}>
        <PressableScale
          onPress={() => {
            setOpen(null);
            onChange({ date: null, time: null });
          }}
          accessibilityRole="radio"
          accessibilityLabel="No date"
          accessibilityState={{ selected: none }}
          style={[styles.chip, none ? [styles.chipOn, { backgroundColor: look.paper }] : null]}
          testID={`${testID}-none`}
        >
          <Text style={[styles.chipWords, none ? styles.chipWordsOn : null]}>No date</Text>
        </PressableScale>
      </View>
    </Field>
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
  const look = useLook();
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
              style={[styles.chip, !value ? [styles.chipOn, { backgroundColor: look.paper }] : null]}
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
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderCurve: "continuous",
    backgroundColor: COLORS.bg,
  },
  // What's in it: `.sheet-up`'s padding and gap, its scroll shrinking with the sheet.
  content: { flexShrink: 1, minHeight: 0, paddingTop: 8, paddingHorizontal: 16, gap: 14 },
  // `.sheet-up.read`.
  reading: { gap: 18, paddingHorizontal: 20 },
  grab: { alignSelf: "center", width: 36, height: 5, borderRadius: 3, backgroundColor: COLORS.lineStrong },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 },
  heading: { flexShrink: 1 },
  readTitle: { fontSize: 22, lineHeight: 28, letterSpacing: -0.3 },
  // `.sheet-sub`.
  sub: { marginTop: 2, fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20, color: SECONDARY_TEXT },
  close: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.surface2,
  },
  // It shrinks with the sheet when the keyboard is up, and scrolls, while the foot (Save) stays in sight under it.
  scroll: { flexGrow: 0, flexShrink: 1 },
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
  // `.when`: the day a little wider than the time.
  when: { flexDirection: "row", gap: 8 },
  whenDate: { flex: 1.4, minWidth: 0 },
  whenTime: { flex: 1, minWidth: 0 },
  chips: { flexDirection: "row", gap: 6, marginTop: 2 },
  chipRows: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  readOnly: { fontFamily: FONTS.regular, fontSize: 18, lineHeight: 24, color: COLORS.ink3 },
  deleteWord: { height: 44, alignItems: "center", justifyContent: "center" },
  deleteWords: { fontFamily: FONTS.medium, fontSize: 18, lineHeight: 24, color: COLORS.over },
  chip: {
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.surface,
  },
  // The app's own colour: Expenses' cyan paper, To-do's orange (`poc.html` tdSheet, `.td-theme`).
  chipOn: { backgroundColor: COLORS.paper },
  chipWords: { fontFamily: FONTS.medium, fontSize: 16, lineHeight: 22, color: COLORS.ink },
  chipWordsOn: { color: ON_BRAND },
});
