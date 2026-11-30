// A sheet over a scrim (`poc.html` `.sheet-up`): radius 28 at the top, a grabber, its title and ✕. It slides up over 260 ms
// and goes at once, as the prototype's does. A sheet that only explains (`.sheet-up.read`) sits wider, its title smaller,
// with a line under it. Fields are filled, with no ring, darkening while typed in; a red ring only on error. The day
// and date fields open a wheel in place. A choice of a few is one row opening a pull-down (R44 §2, SelectField), and a
// to-do's When one row opening a panel of Date and Time switches (R44 §5, WhenField).
//
// A sheet whose content changes in place (a row's preview turning into its edit form and back, `poc.html` v70) is one
// DrawerShell, which slides up once: a Drawer drawn inside it is only its content, so nothing slides again or flashes.
// The shell is a floating layer of its own (PortalScope), so a pull-down opened in it floats over the sheet.
//
// With `small`, its head is v88's (`board-v88.html` `#display .sheet-h .t-title`, `.x-btn`): the title 22/28 and Close
// round 10 on the soft grey, as a calendar's day sheet and the Currency pick list have it. With `toast`, what a change
// made in it says (a tick's "Done" and its Undo) shows over it, where the page's own toast, under the scrim, can't be
// seen or reached. With `reach`, its scroll reaches that far into the sheet's left gutter and pads its content back by
// as much, so nothing moves while a control pulled past the content's edge (a day sheet's tick) stays inside the
// scroll's clip.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from "react-native";
import Animated, { FadeIn, SlideInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

import { addDays, dayMonth, dayWord, monthName, yearOf, type MonthDay, type Ymd } from "@storelah/shared/money/ymd";

import { FlowToast } from "@/features/numbers/FlowToast";
import { useCurrency } from "@/lib/currency";
import { FloatCard, useFloatCard } from "@/ui/FloatCard";
import { Icon } from "@/ui/Icon";
import { PickMenu, type PickOption, type WindowRect } from "@/ui/Menu";
import { EASE_PAGER } from "@/ui/motion";
import { PortalScope } from "@/ui/Portal";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, SCRIM, SECONDARY_TEXT, useLook } from "@/ui/tokens";

import { amountText, DAY_CHOICES, DAY_LABELS, dayIndex, withCommas, yearChoices } from "./flow";
import { FLOW_TEXT, ON_BRAND } from "./parts";
import { monthOf, monthWeeks, shiftMonth, whenDay, whenTime, whenWords } from "./when";
import { Wheel } from "./Wheel";

/** Whether a Drawer is drawn inside a DrawerShell that is already up. */
const InShell = createContext(false);

/**
 * The sheet itself, over its scrim: it slides up once, and its content (a Drawer's) can change in place. The scrim
 * closes it; whatever is drawn in it brings its own padding. With `card` (a row's preview, round 46b) what's in it
 * floats instead: a card that grows out of the row that was tapped and settles at reading height (ui/FloatCard.tsx).
 * Turning `card` off (the preview's Edit) brings the drawer up from the bottom in its place, over the same scrim, and
 * turning it back on brings the card back.
 */
export function DrawerShell({
  onClose,
  children,
  card = false,
  held = false,
  testID,
}: {
  /** The scrim's: the dimmed background closes the whole sheet, unless it's `held`. */
  onClose: () => void;
  children: ReactNode;
  /** A floating card rather than a drawer from the bottom. */
  card?: boolean;
  /** A row edited in place in its card (rounds 47 and 48): neither the dimmed page nor a swipe down closes it. */
  held?: boolean;
  testID: string;
}) {
  const { bottom } = useSafeAreaInsets();
  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <PortalScope>
        <KeyboardAvoidingView behavior="padding" style={styles.root}>
          <Animated.View entering={FadeIn.duration(260)} style={StyleSheet.absoluteFill}>
            <Pressable
              style={styles.scrim}
              onPress={held ? undefined : onClose}
              accessibilityRole="button"
              accessibilityLabel="Close"
              testID={`${testID}-scrim`}
            />
          </Animated.View>
          {card ? (
            <FloatCard key="card" onClose={onClose} swipes={!held} testID={testID}>
              <InShell.Provider value>{children}</InShell.Provider>
            </FloatCard>
          ) : (
            <Animated.View
              key="sheet"
              entering={SlideInDown.duration(260).easing(EASE_PAGER)}
              style={[styles.sheet, { paddingBottom: Math.max(bottom, 34) }]}
              accessibilityViewIsModal
              testID={testID}
            >
              <InShell.Provider value>{children}</InShell.Provider>
            </Animated.View>
          )}
        </KeyboardAvoidingView>
      </PortalScope>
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
  small = false,
  toast = false,
  reach = 0,
  foot,
  band,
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
   * v88's head (the board's `#display .sheet-h .t-title`, `.x-btn`): the title 22/28, Close round 10 on the soft grey,
   * as a calendar's day sheet and a pick list (Currency) have it.
   */
  small?: boolean;
  /**
   * Its own toast over it, which the page's own reads out (a day sheet's tick says "Done" with its Undo). Only a Drawer
   * that brings its own shell draws it; inside another's shell, that shell's owner does.
   */
  toast?: boolean;
  /**
   * How far its scroll reaches into the sheet's left gutter, its content padded back by as much: React Native drops a
   * touch outside a view that clips, and a scroll always does, so a control pulled left past the content's edge (a day
   * sheet's tick, the board's -12) needs the scroll to reach as far. At most the sheet's own 16.
   */
  reach?: number;
  /**
   * Under the form, outside its scroll: a form's Save (and Delete). With the keyboard up the sheet is cut to the room
   * above it, and the form scrolls while these stay in sight. At rest they sit where the form's last children would.
   */
  foot?: ReactNode;
  /** In place of its head: a row's form in its preview's card heads it with the preview's band (Cancel, Done). */
  band?: ReactNode;
  testID: string;
}) {
  const inShell = useContext(InShell);
  // In a floating card (a row's form in place of its preview) there is no grab handle: the card has none.
  const inCard = useFloatCard() !== null;
  const content = (
    <View
      style={[styles.content, read ? styles.reading : null, inCard ? (band ? styles.underBand : styles.inCard) : null]}
      testID={inShell ? testID : undefined}
    >
      {inCard ? null : <View style={styles.grab} />}
      {band ?? (
        <View style={styles.head}>
          <View style={styles.heading}>
            <Text
              style={[FLOW_TEXT.question, read ? styles.readTitle : null, small ? styles.smallTitle : null]}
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
              style={[styles.close, small ? styles.smallClose : null]}
              testID={`${testID}-close`}
            >
              <Icon name="close" size={16} tone="ink2" />
            </PressableScale>
          ) : null}
        </View>
      )}
      <ScrollView
        style={[styles.scroll, reach ? { marginLeft: -reach } : null]}
        contentContainerStyle={[styles.body, reach ? { paddingLeft: reach } : null]}
        bounces={false}
        keyboardShouldPersistTaps="handled"
        testID={`${testID}-scroll`}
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
      {toast ? <FlowToast announce={false} /> : null}
    </DrawerShell>
  );
}

/**
 * A field's label over it, the same for every field (round 45). A row that says its label itself (a pull-down, When)
 * keeps it from screen readers, so it isn't read twice.
 */
function FieldLabel({ label, spoken = false }: { label: string; spoken?: boolean }) {
  return (
    <Text
      style={styles.label}
      accessibilityElementsHidden={!spoken}
      importantForAccessibility={spoken ? "auto" : "no-hide-descendants"}
    >
      {label}
    </Text>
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
      <FieldLabel label={label} spoken />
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

/** One line of a note field: its text's line height, and what its padding adds. */
const NOTE_LINE = 24;
const NOTE_PAD = 18;

/**
 * A note (R44 §4, `board-v60` `.note-field`): a filled field of several lines that grows from one to `lines` as it's
 * typed in, then scrolls. It may be left empty.
 */
export function NoteField({ lines, style, ...rest }: TextInputProps & { lines: number }) {
  return (
    <FilledInput
      {...rest}
      multiline
      scrollEnabled
      textAlignVertical="top"
      style={[{ maxHeight: lines * NOTE_LINE + NOTE_PAD }, style]}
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

/** An up-down chevron: the row opens a pull-down (SF Symbols' chevron.up.chevron.down). */
function UpDownGlyph({ color }: { color: string }) {
  return (
    <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round">
      <Path d="M7.5 9.5 12 5l4.5 4.5M7.5 14.5 12 19l4.5-4.5" strokeLinejoin="round" />
    </Svg>
  );
}

/** What a row of several choices reads: "Food, Transport", or "3 chosen" past two. */
export function chosenWords(options: readonly PickOption[], chosen: readonly string[]): string {
  const words = options.filter(({ value }) => chosen.includes(value)).map(({ label }) => label);
  return words.length > 2 ? `${words.length} chosen` : words.join(", ");
}

type SelectProps = {
  label: string;
  options: readonly PickOption[];
  testID: string;
} & (
  | { multiple?: false; value: string; onChange: (value: string) => void }
  | { multiple: true; value: readonly string[]; onChange: (value: string[]) => void }
);

/** How long a pull-down waits for the keyboard to go before it measures its row anyway. */
const KEYBOARD_GONE_MS = 400;

/**
 * A choice of a few, or of several (`multiple`), as one row (R44 §2): its label over it, as every field's (round 45:
 * "How come category doesnt have label field?"), then the row with the chosen value and an up-down chevron. A tap
 * opens its pull-down under it (PickMenu), a tick on each chosen option. With the keyboard up (What
 * starts typing), the tap puts it away first and measures the row once it has gone and the sheet has settled, so the
 * menu never opens behind the keyboard or where the row was.
 */
export function SelectField(props: SelectProps) {
  const { label, options, testID, value } = props;
  const row = useRef<View>(null);
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<WindowRect | null>(null);
  const chosen: readonly string[] = typeof value === "string" ? [value] : value;
  const shown = props.multiple
    ? chosenWords(options, chosen)
    : (options.find(({ value }) => value === chosen[0])?.label ?? "");
  const pick = (picked: string) => {
    if (!props.multiple) return props.onChange(picked);
    props.onChange(chosen.includes(picked) ? chosen.filter((v) => v !== picked) : [...chosen, picked]);
  };
  return (
    <View style={styles.field}>
      <FieldLabel label={label} />
      <Pressable
        ref={row}
        collapsable={false}
        onPress={() => {
          setOpen(true);
          const measure = () =>
            row.current?.measureInWindow((x, y, width, height) => setAnchor({ x, y, width, height }));
          if (!Keyboard.isVisible()) return measure();
          let done = false;
          const once = () => {
            if (done) return;
            done = true;
            hidden.remove();
            clearTimeout(late);
            measure();
          };
          const hidden = Keyboard.addListener("keyboardDidHide", once);
          const late = setTimeout(once, KEYBOARD_GONE_MS);
          Keyboard.dismiss();
        }}
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${shown}`}
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => [styles.input, styles.row, pressed ? styles.typing : null]}
        testID={testID}
      >
        <View style={styles.rowValue}>
          <Text style={styles.rowWords} numberOfLines={1}>
            {shown}
          </Text>
          <UpDownGlyph color={SECONDARY_TEXT} />
        </View>
      </Pressable>
      {open ? (
        <PickMenu
          anchor={anchor}
          label={label}
          options={options}
          chosen={chosen}
          multiple={props.multiple}
          onPick={pick}
          onClose={() => {
            setOpen(false);
            setAnchor(null);
          }}
          testID={`${testID}-menu`}
        />
      ) : null}
    </View>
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
  const { symbol, unit } = useCurrency();
  return (
    <View style={[styles.amount, focused ? styles.typing : null, bad ? styles.bad : null]}>
      <Text style={styles.amountRm}>{symbol}</Text>
      <TextInput
        value={`${withCommas(whole)}${cents === undefined ? "" : `.${cents}`}`}
        onChangeText={(t) => onChange(amountText(t, decimal))}
        keyboardType={decimal ? "decimal-pad" : "number-pad"}
        autoComplete="off"
        accessibilityLabel={`Amount in ${unit}`}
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

const WEEK_LETTERS = ["M", "T", "W", "T", "F", "S", "S"];

/**
 * A compact month (Reminders' inline calendar) on white: its name with back and on arrows, weeks from Monday, today in
 * Storelah's blue and the chosen day filled with it.
 */
function MonthCalendar({
  value,
  today,
  onPick,
  testID,
}: {
  value: Ymd;
  today: Ymd;
  onPick: (date: Ymd) => void;
  testID: string;
}) {
  const [month, setMonth] = useState(() => monthOf(value));
  const arrow = (by: number, name: "back" | "chevronRight", word: string) => (
    <PressableScale
      onPress={() => setMonth(shiftMonth(month, by))}
      feedback="opacity"
      accessibilityRole="button"
      accessibilityLabel={word}
      style={styles.calArrow}
      testID={`${testID}-${by < 0 ? "back" : "on"}`}
    >
      <Icon name={name} size={18} tone="ink2" />
    </PressableScale>
  );
  return (
    <View style={styles.cal} testID={testID}>
      <View style={styles.calHead}>
        <Text style={styles.calTitle} accessibilityRole="header" testID={`${testID}-month`}>
          {`${monthName(month)} ${yearOf(month)}`}
        </Text>
        <View style={styles.calArrows}>
          {arrow(-1, "back", "Previous month")}
          {arrow(1, "chevronRight", "Next month")}
        </View>
      </View>
      <View style={styles.calWeek}>
        {WEEK_LETTERS.map((w, i) => (
          <Text key={i} style={styles.calLetter} importantForAccessibility="no">
            {w}
          </Text>
        ))}
      </View>
      {monthWeeks(month).map((week, i) => (
        <View key={i} style={styles.calWeek}>
          {week.map((day, k) => {
            if (!day) return <View key={k} style={styles.calDay} />;
            const on = day === value;
            const now = day === today;
            return (
              <Pressable
                key={day}
                onPress={() => onPick(day)}
                accessibilityRole="button"
                accessibilityLabel={whenDay(day, today)}
                accessibilityState={{ selected: on }}
                style={styles.calDay}
                testID={`${testID}-${day}`}
              >
                <View style={[styles.calDot, on ? styles.calDotOn : null]}>
                  <Text
                    style={[styles.calNumber, now ? styles.calToday : null, on ? styles.calNumberOn : null]}
                    tabular
                  >
                    {Number(day.slice(8, 10))}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

/** One of the panel's switches: its word, what it holds under it in the app's colour, and the switch. */
function SwitchRow({
  label,
  value,
  on,
  onToggle,
  onOpen,
  testID,
}: {
  label: string;
  value: string;
  on: boolean;
  onToggle: (on: boolean) => void;
  /** Its words, when on: open what it holds (the calendar, the wheel). */
  onOpen: () => void;
  testID: string;
}) {
  return (
    <View style={styles.switchRow}>
      <Pressable
        onPress={on ? onOpen : () => onToggle(true)}
        accessible={false}
        style={styles.switchWords}
        testID={`${testID}-words`}
      >
        <Text style={FLOW_TEXT.body}>{label}</Text>
        {on && value ? <Text style={styles.switchValue}>{value}</Text> : null}
      </Pressable>
      <Switch
        value={on}
        onValueChange={onToggle}
        trackColor={{ true: COLORS.brand, false: undefined }}
        accessibilityLabel={label}
        accessibilityValue={on && value ? { text: value } : undefined}
        testID={testID}
      />
    </View>
  );
}

/**
 * When (R44 §5, Apple Reminders, `board-v60` `.when-panel`): one row, "No date", "Tue, 24 Nov" or "Tue, 24 Nov,
 * 8:00 pm". A tap opens its panel under it: a Date switch, with Today and Tomorrow and a compact calendar when on, then a
 * Time switch, with a time wheel when on, and Clear and Done. A day turned on is `around` (today); a time, 9:00 am. The
 * app has no native date picker (adding one is a native build), so the calendar is drawn here and the time is the
 * forms' own wheel.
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
  const [open, setOpen] = useState(false);
  // What the panel shows of the day and the time it holds: the calendar or the wheel.
  const [part, setPart] = useState<"date" | "time">(time ? "time" : "date");
  const shown = whenWords(date, time, around);
  const day = date ?? (time ? around : null);
  return (
    <View style={styles.field}>
      <FieldLabel label={label} />
      <Pressable
        onPress={() => setOpen(!open)}
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${shown}`}
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => [styles.input, styles.row, pressed ? styles.typing : null]}
        testID={testID}
      >
        <View style={styles.rowValue}>
          <Text style={styles.rowWords} numberOfLines={1} testID={`${testID}-value`}>
            {shown}
          </Text>
          <UpDownGlyph color={SECONDARY_TEXT} />
        </View>
      </Pressable>
      {open ? (
        <View style={styles.panel} testID={`${testID}-panel`}>
          <SwitchRow
            label="Date"
            value={day ? whenDay(day, around) : ""}
            on={!!day}
            onToggle={(on) => {
              setPart("date");
              onChange(on ? { date: around, time: null } : { date: null, time: null });
            }}
            onOpen={() => setPart("date")}
            testID={`${testID}-date`}
          />
          {day && part === "date" ? (
            <>
              <View style={styles.quick}>
                {[
                  { word: "Today", on: around },
                  { word: "Tomorrow", on: addDays(around, 1) },
                ].map((q) => (
                  <PressableScale
                    key={q.word}
                    onPress={() => onChange({ date: q.on, time })}
                    accessibilityRole="button"
                    accessibilityLabel={q.word}
                    accessibilityState={{ selected: day === q.on }}
                    style={[styles.quickPill, day === q.on ? styles.quickOn : null]}
                    testID={`${testID}-${q.word.toLowerCase()}`}
                  >
                    <Text style={[styles.quickWords, day === q.on ? styles.quickWordsOn : null]}>{q.word}</Text>
                  </PressableScale>
                ))}
              </View>
              <MonthCalendar
                key={day}
                value={day}
                today={around}
                onPick={(next) => onChange({ date: next, time })}
                testID={`${testID}-calendar`}
              />
            </>
          ) : null}
          {day ? (
            <SwitchRow
              label="Time"
              value={time ? whenTime(time) : ""}
              on={!!time}
              onToggle={(on) => {
                setPart(on ? "time" : "date");
                onChange({ date: day, time: on ? OPENING_TIME : null });
              }}
              onOpen={() => setPart("time")}
              testID={`${testID}-time`}
            />
          ) : null}
          {day && time && part === "time" ? (
            <TimeWheels
              value={time}
              onChange={(next) => onChange({ date: day, time: next })}
              testID={`${testID}-time`}
            />
          ) : null}
          <View style={styles.panelFoot}>
            <PressableScale
              onPress={() => {
                setOpen(false);
                setPart("date");
                onChange({ date: null, time: null });
              }}
              feedback="opacity"
              accessibilityRole="button"
              accessibilityLabel="Clear"
              style={styles.panelButton}
              testID={`${testID}-clear`}
            >
              <Text style={styles.panelClear}>Clear</Text>
            </PressableScale>
            <PressableScale
              onPress={() => setOpen(false)}
              feedback="opacity"
              accessibilityRole="button"
              accessibilityLabel="Done"
              style={styles.panelButton}
              testID={`${testID}-done`}
            >
              <Text style={styles.panelDone}>Done</Text>
            </PressableScale>
          </View>
        </View>
      ) : null}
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
  // The card's own 20 under it; 20 over the title, clear of its corner.
  inCard: { paddingTop: 20 },
  // Headed by a preview's band: the band starts at the card's top edge.
  underBand: { paddingTop: 0 },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 },
  heading: { flexShrink: 1 },
  readTitle: { fontSize: 22, lineHeight: 28, letterSpacing: -0.3 },
  // `#display .sheet-h .t-title`: v88's sheet title, 22/28 at `.t-title`'s -0.48.
  smallTitle: { fontSize: 22, lineHeight: 28 },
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
  // v88's `.x-btn`: round 10, on the soft grey.
  smallClose: { borderRadius: 10, borderCurve: "continuous", backgroundColor: COLORS.surface },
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
  // A row that opens a pull-down or a panel: 44 high, under its label as every field is (round 45), its value as an
  // input's, then the chevron at its end.
  row: { minHeight: 44, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 12 },
  rowValue: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  rowWords: { flexShrink: 1, fontFamily: FONTS.regular, fontSize: 18, lineHeight: 24, color: COLORS.ink },
  // When's panel (`.when-panel`): the field's fill, 12 round, 12 by 14 in, 10 between its switches and what they hold.
  panel: {
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderCurve: "continuous",
    backgroundColor: COLORS.surface,
  },
  switchRow: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 12 },
  switchWords: { flex: 1, minWidth: 0, justifyContent: "center" },
  switchValue: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20, color: COLORS.brand },
  // Today and Tomorrow: white pills, 32 high.
  quick: { flexDirection: "row", gap: 8 },
  quickPill: {
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.bg,
  },
  quickOn: { backgroundColor: COLORS.brandTint },
  quickWords: { fontFamily: FONTS.medium, fontSize: 16, lineHeight: 22, color: COLORS.ink },
  quickWordsOn: { color: COLORS.brand },
  panelFoot: { flexDirection: "row", justifyContent: "space-between" },
  panelButton: { height: 44, minWidth: 64, justifyContent: "center" },
  panelClear: { fontFamily: FONTS.medium, fontSize: 17, lineHeight: 22, color: COLORS.brand },
  panelDone: { fontFamily: FONTS.semibold, fontSize: 17, lineHeight: 22, color: COLORS.brand, textAlign: "right" },
  // The compact month on white: its name and arrows, then seven columns of 40 high days.
  cal: {
    paddingHorizontal: 8,
    paddingBottom: 8,
    borderRadius: 10,
    borderCurve: "continuous",
    backgroundColor: COLORS.bg,
  },
  calHead: { height: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingLeft: 6 },
  calTitle: { fontFamily: FONTS.semibold, fontSize: 17, lineHeight: 22, color: COLORS.ink },
  calArrows: { flexDirection: "row" },
  calArrow: { width: 44, height: 40, alignItems: "center", justifyContent: "center" },
  calWeek: { flexDirection: "row" },
  calLetter: {
    flex: 1,
    textAlign: "center",
    fontFamily: FONTS.medium,
    fontSize: 13,
    lineHeight: 24,
    color: SECONDARY_TEXT,
  },
  calDay: { flex: 1, height: 40, alignItems: "center", justifyContent: "center" },
  calDot: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  calDotOn: { backgroundColor: COLORS.brand },
  calNumber: { fontFamily: FONTS.regular, fontSize: 17, lineHeight: 22, color: COLORS.ink },
  calToday: { fontFamily: FONTS.semibold, color: COLORS.brand },
  calNumberOn: { fontFamily: FONTS.semibold, color: COLORS.bg },
  chips: { flexDirection: "row", gap: 6, marginTop: 2 },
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
