// A sheet over a scrim (`poc.html` `.sheet-up`): radius 28 at the top, a grabber, its title and ✕. It slides up over 260 ms
// and goes at once, as the prototype's does. It closes three ways (round 93, AUDIT #1): ✕, the dimmed page, and a swipe
// down from its top (the grabber and the title's row) that follows the finger and closes past 30% of its height or on
// a flick, else springs back (ui/FloatCard.tsx useSwipeDown); a held sheet refuses the swipe as it refuses the tap. A sheet that only explains (`.sheet-up.read`) sits wider, its title smaller,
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
// made in it says (a toast, or the undo ring after a tick) shows over it, where the page's own, under the scrim, can't
// be seen or reached. With `reach`, its scroll reaches that far into the sheet's left gutter and pads its content back by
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
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Animated, { FadeIn, SlideInDown, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Path, Rect } from "react-native-svg";

import { addDays, dayMonth, dayWord, monthName, yearOf, type MonthDay, type Ymd } from "@storelah/shared/money/ymd";

import { VEIL_IN_MS, VEIL_OUT_MS } from "@/features/capture/Veil";
import { FlowToast } from "@/features/numbers/FlowToast";
import { useCurrency } from "@/lib/currency";
import { DRAWER_SWIPE, FloatCard, useFloatCard, useSwipeDown } from "@/ui/FloatCard";
import { Icon } from "@/ui/Icon";
import { PickMenu, type PickOption, type WindowRect } from "@/ui/Menu";
import { EASE_OUT, EASE_PAGER } from "@/ui/motion";
import { PortalScope } from "@/ui/Portal";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, useLook, useTheme, useThemedStyles, type ThemeLook } from "@/ui/tokens";

import { amountText, DAY_CHOICES, DAY_LABELS, dayIndex, withCommas, yearChoices } from "./flow";
import { ON_BRAND, useFlowText } from "./parts";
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
  veiled = false,
  over,
  testID,
}: {
  /** The scrim's: the dimmed background closes the whole sheet, unless it's `held`. */
  onClose: () => void;
  children: ReactNode;
  /** A floating card rather than a drawer from the bottom. */
  card?: boolean;
  /** A row edited in place in its card (rounds 47 and 48): neither the dimmed page nor a swipe down closes it. */
  held?: boolean;
  /**
   * The dock's veil stands in for the dim (a preview's change being recorded, the board's `.svmic`): the dim fades as the
   * veil comes in under it, and comes back as it goes. Meanwhile a tap beside the card does nothing, as on the veil.
   */
  veiled?: boolean;
  /** Drawn over the sheet and its card across the whole screen, not inside the card (a preview's change by voice). */
  over?: ReactNode;
  testID: string;
}) {
  const { bottom } = useSafeAreaInsets();
  const themed = useThemedStyles(makeThemed);
  const dim = useSharedValue(veiled ? 0 : 1);
  useEffect(() => {
    dim.set(withTiming(veiled ? 0 : 1, { duration: veiled ? VEIL_IN_MS : VEIL_OUT_MS, easing: EASE_OUT }));
  }, [veiled, dim]);
  const dimStyle = useAnimatedStyle(() => ({ opacity: dim.get() }));
  // The drawer's swipe down, from its top only: below it a wheel or a list scrolls (round 93).
  const tall = useSharedValue(0);
  const { pan, drag } = useSwipeDown({
    testID: `${testID}-sheet`,
    enabled: !card && !held && !veiled,
    onClose,
    height: tall,
    from: DRAWER_SWIPE.reach,
  });
  const follow = useAnimatedStyle(() => ({ transform: [{ translateY: drag.get() }] }));
  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <PortalScope>
        <KeyboardAvoidingView behavior="padding" style={styles.root}>
          <Animated.View entering={FadeIn.duration(260)} style={StyleSheet.absoluteFill}>
            <Animated.View style={[StyleSheet.absoluteFill, dimStyle]} testID={`${testID}-dim`}>
              <Pressable
                style={[styles.scrim, themed.scrim]}
                onPress={held || veiled ? undefined : onClose}
                accessibilityRole="button"
                accessibilityLabel="Close"
                testID={`${testID}-scrim`}
              />
            </Animated.View>
          </Animated.View>
          {card ? (
            <FloatCard key="card" onClose={onClose} swipes={!held} testID={testID}>
              <InShell.Provider value>{children}</InShell.Provider>
            </FloatCard>
          ) : (
            <Animated.View
              key="sheet"
              entering={SlideInDown.duration(260).easing(EASE_PAGER)}
              style={styles.sheetFrame}
            >
              <GestureDetector gesture={pan}>
                <Animated.View
                  onLayout={(e) => tall.set(e.nativeEvent.layout.height)}
                  style={[styles.sheet, themed.page, { paddingBottom: Math.max(bottom, 34) }, follow]}
                  accessibilityViewIsModal
                  testID={testID}
                >
                  <InShell.Provider value>{children}</InShell.Provider>
                </Animated.View>
              </GestureDetector>
            </Animated.View>
          )}
          {over ? (
            <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
              {over}
            </View>
          ) : null}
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
   * Its own toast and undo ring over it, which the page's own reads out (a day sheet's tick offers Undo). Only a Drawer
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
  const flow = useFlowText();
  const themed = useThemedStyles(makeThemed);
  const content = (
    <View
      style={[styles.content, read ? styles.reading : null, inCard ? (band ? styles.underBand : styles.inCard) : null]}
      testID={inShell ? testID : undefined}
    >
      {inCard ? null : <View style={[styles.grab, themed.grab]} />}
      {band ?? (
        <View style={styles.head}>
          <View style={styles.heading}>
            <Text
              style={[flow.question, read ? styles.readTitle : null, small ? styles.smallTitle : null]}
              numberOfLines={2}
              accessibilityRole="header"
            >
              {title}
            </Text>
            {sub ? <Text style={[styles.sub, themed.secondary]}>{sub}</Text> : null}
          </View>
          {closes ? (
            <PressableScale
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel={closeLabel ?? "Close"}
              style={[styles.close, small ? [styles.smallClose, themed.surface] : themed.surface2]}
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
      {toast ? <FlowToast announce={false} ring={{ above: 0 }} /> : null}
    </DrawerShell>
  );
}

/**
 * A field's label over it, the same for every field (round 45). A row that says its label itself (a pull-down, When)
 * keeps it from screen readers, so it isn't read twice.
 */
function FieldLabel({ label, spoken = false }: { label: string; spoken?: boolean }) {
  const themed = useThemedStyles(makeThemed);
  return (
    <Text
      style={[styles.label, themed.ink2]}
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
  const t = useTheme();
  const themed = useThemedStyles(makeThemed);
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
      placeholderTextColor={t.placeholder}
      keyboardAppearance={t.keyboard}
      style={[styles.input, themed.input, focused ? themed.typing : null, bad ? themed.bad : null, style]}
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
  const themed = useThemedStyles(makeThemed);
  return (
    <Field label={label}>
      <View style={[styles.input, themed.input]} accessible accessibilityLabel={`${label}, ${value}`} testID={testID}>
        <Text style={[styles.readOnly, themed.secondary]}>{value}</Text>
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
  const t = useTheme();
  const themed = useThemedStyles(makeThemed);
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
        style={({ pressed }) => [styles.input, themed.input, styles.row, pressed ? themed.typing : null]}
        testID={testID}
      >
        <View style={styles.rowValue}>
          <Text style={[styles.rowWords, themed.ink]} numberOfLines={1}>
            {shown}
          </Text>
          <UpDownGlyph color={t.secondaryText} />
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
  const themed = useThemedStyles(makeThemed);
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
      <Text style={[styles.deleteWords, themed.over]}>Delete</Text>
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
  const t = useTheme();
  const themed = useThemedStyles(makeThemed);
  return (
    <View style={[styles.amount, themed.surface, focused ? themed.typing : null, bad ? themed.bad : null]}>
      <Text style={[styles.amountRm, themed.secondary]}>{symbol}</Text>
      <TextInput
        value={`${withCommas(whole)}${cents === undefined ? "" : `.${cents}`}`}
        onChangeText={(t) => onChange(amountText(t, decimal))}
        keyboardType={decimal ? "decimal-pad" : "number-pad"}
        autoComplete="off"
        accessibilityLabel={`Amount in ${unit}`}
        placeholder={placeholder}
        placeholderTextColor={t.placeholder}
        keyboardAppearance={t.keyboard}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[styles.amountInput, themed.ink]}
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
  const flow = useFlowText();
  const themed = useThemedStyles(makeThemed);
  return (
    <Field label={label}>
      <Pressable
        onPress={() => setOpen(!open)}
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${shown || "not set"}`}
        style={[styles.input, themed.input, styles.pickField, bad ? themed.bad : null]}
        testID={testID}
      >
        <Text style={shown ? flow.body : [styles.placeholder, themed.secondary]}>{shown || "Pick a date"}</Text>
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
export function TimeWheels({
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
export function MonthCalendar({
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
  const themed = useThemedStyles(makeThemed);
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
    <View style={[styles.cal, themed.page]} testID={testID}>
      <View style={styles.calHead}>
        <Text style={[styles.calTitle, themed.ink]} accessibilityRole="header" testID={`${testID}-month`}>
          {`${monthName(month)} ${yearOf(month)}`}
        </Text>
        <View style={styles.calArrows}>
          {arrow(-1, "back", "Previous month")}
          {arrow(1, "chevronRight", "Next month")}
        </View>
      </View>
      <View style={styles.calWeek}>
        {WEEK_LETTERS.map((w, i) => (
          <Text key={i} style={[styles.calLetter, themed.secondary]} importantForAccessibility="no">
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
                    style={[
                      styles.calNumber,
                      themed.ink,
                      now ? [styles.calToday, themed.brandInk] : null,
                      on ? styles.calNumberOn : null,
                    ]}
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

/** The Due date panel's grey outline marks (board v103 `WP_I`): 20 pt at 1.7 on a 24 grid. */
const WHEN_MARKS = {
  today: (
    <>
      <Circle cx={12} cy={12} r={4} />
      <Path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
    </>
  ),
  tomorrow: <Path d="M4 12h15M13 6l6 6-6 6" />,
  day: (
    <>
      <Rect x={3.5} y={5} width={17} height={15.5} rx={3.5} />
      <Path d="M3.5 10h17M8 3v4M16 3v4" />
    </>
  ),
  time: (
    <>
      <Circle cx={12} cy={12} r={8.5} />
      <Path d="M12 7.5V12l3 2" />
    </>
  ),
  none: (
    <>
      <Circle cx={12} cy={12} r={8.5} />
      <Path d="M6 6l12 12" />
    </>
  ),
} as const;

function WhenMark({
  name,
  color,
  size = 20,
  stroke = 1.7,
}: {
  name: keyof typeof WHEN_MARKS;
  color: string;
  size?: number;
  stroke?: number;
}) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {WHEN_MARKS[name]}
    </Svg>
  );
}

/** A small line mark of the panel (board `I.tick`, `WP_I.x`, `WP_I.go`), 16 pt. */
function PanelGlyph({ d, color, stroke = 2 }: { d: string; color: string; stroke?: number }) {
  return (
    <Svg
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <Path d={d} />
    </Svg>
  );
}
const TICK_D = "M5 12.5l4.5 4.5L19 7.5";
const REMOVE_D = "M6 6l12 12M18 6 6 18";
const GO_D = "m9 6 6 6-6 6";

/** The panel's measures (board v103 `.wp58`): rows 48 high, 12 between the mark and the words, hairlines from 32 in. */
export const WHEN_PANEL = { row: 48, gap: 12, mark: 20, lineFrom: 32 };

/**
 * To-do's Due date panel (board v103 `tdWhenPanel`, round 58, after Todoist's scheduler, Things' When and Apple
 * Reminders): a plain list split by hairlines. Today and Tomorrow, each with its weekday on the right; Another day, with
 * the date on the right once one is chosen, opening the drawn month under it (the app has no native date picker: adding
 * one is a native build); Time, once there is a day, as Add or the time with its remove, the time opening the forms'
 * wheel; and No date. Grey outline marks, a tick on the one chosen. No date clears the day and the time and closes it.
 */
export function WhenPanel({
  date,
  time,
  around,
  onChange,
  onClose,
  inPlace = false,
  testID,
}: {
  date: Ymd | null;
  time: string | null;
  around: Ymd;
  onChange: (next: { date: Ymd | null; time: string | null }) => void;
  onClose: () => void;
  /** Under a preview's badges, edited in place (`.sv-ip .when-panel.wp58`): 4 back up from the card's 14. */
  inPlace?: boolean;
  testID: string;
}) {
  const theme = useTheme();
  const themed = useThemedStyles(makeWhenThemed);
  const grey = theme.secondaryText;
  const tomorrow = addDays(around, 1);
  const chosen = !date ? "none" : date === around ? "today" : date === tomorrow ? "tomorrow" : "day";
  const [calendar, setCalendar] = useState(false);
  const [wheels, setWheels] = useState(false);
  const row = (
    key: "today" | "tomorrow" | "day" | "none",
    words: string,
    value: string,
    onPress: () => void,
    first = false,
  ) => {
    const on = chosen === key;
    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={value ? `${words}, ${value}` : words}
        accessibilityState={{ selected: on }}
        style={styles.wpRow}
        testID={`${testID}-${key}`}
      >
        {first ? null : <View style={[styles.wpLine, themed.line]} />}
        <WhenMark name={key} color={grey} />
        <Text style={[styles.wpWords, themed.ink, on ? styles.wpWordsOn : null]} numberOfLines={1}>
          {words}
        </Text>
        {value ? (
          <Text style={[styles.wpValue, themed.secondary]} tabular numberOfLines={1}>
            {value}
          </Text>
        ) : null}
        <View style={styles.wpEnd}>
          {on ? (
            <PanelGlyph d={TICK_D} color={theme.ink.ink} />
          ) : key === "day" ? (
            <PanelGlyph d={GO_D} color={grey} />
          ) : null}
        </View>
      </Pressable>
    );
  };
  return (
    <View style={[styles.wp, inPlace ? styles.wpInPlace : null]} testID={`${testID}-panel`}>
      {row("today", "Today", WEEKDAY_SHORT(around), () => onChange({ date: around, time }), true)}
      {row("tomorrow", "Tomorrow", WEEKDAY_SHORT(tomorrow), () => onChange({ date: tomorrow, time }))}
      {row("day", "Another day", chosen === "day" && date ? whenDay(date, around) : "", () => setCalendar(!calendar))}
      {calendar ? (
        <MonthCalendar
          key={date ?? around}
          value={date ?? around}
          today={around}
          onPick={(next) => {
            setCalendar(false);
            onChange({ date: next, time });
          }}
          testID={`${testID}-calendar`}
        />
      ) : null}
      {date ? (
        <View style={styles.wpRow} testID={`${testID}-time`}>
          <View style={[styles.wpLine, themed.line]} />
          <WhenMark name="time" color={grey} />
          <Text style={[styles.wpWords, themed.ink]}>Time</Text>
          {time ? (
            <>
              <Pressable
                onPress={() => setWheels(!wheels)}
                accessibilityRole="button"
                accessibilityLabel={`Time, ${whenTime(time)}`}
                accessibilityState={{ expanded: wheels }}
                style={styles.wpTime}
                testID={`${testID}-time-value`}
              >
                <Text style={[styles.wpTimeWords, themed.ink]} tabular>
                  {whenTime(time)}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setWheels(false);
                  onChange({ date, time: null });
                }}
                accessibilityRole="button"
                accessibilityLabel="Remove the time"
                style={styles.wpRemove}
                testID={`${testID}-time-remove`}
              >
                <PanelGlyph d={REMOVE_D} color={grey} />
              </Pressable>
            </>
          ) : (
            <Pressable
              onPress={() => {
                setWheels(true);
                onChange({ date, time: OPENING_TIME });
              }}
              accessibilityRole="button"
              accessibilityLabel="Add a time"
              style={styles.wpAdd}
              testID={`${testID}-time-add`}
            >
              <Text style={[styles.wpAddWords, { color: theme.brandInk }]}>Add</Text>
            </Pressable>
          )}
        </View>
      ) : null}
      {date && time && wheels ? (
        <TimeWheels value={time} onChange={(next) => onChange({ date, time: next })} testID={`${testID}-time`} />
      ) : null}
      {row("none", "No date", "", () => {
        setCalendar(false);
        setWheels(false);
        onChange({ date: null, time: null });
        onClose();
      })}
    </View>
  );
}

/** A day's short weekday ("Sun"). */
const WEEKDAY_SHORT = (day: Ymd): string => whenDay(day, day).split(",")[0];

/**
 * When (R44 §5, Apple Reminders): one row, "No date", "Tue, 24 Nov" or "Tue, 24 Nov, 8:00 pm". A tap opens the Due date
 * panel under it (WhenPanel, board v103 round 58) and closes it again.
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
  const t = useTheme();
  const themed = useThemedStyles(makeThemed);
  const shown = whenWords(date, time, around);
  return (
    <View style={styles.field}>
      <FieldLabel label={label} />
      <Pressable
        onPress={() => setOpen(!open)}
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${shown}`}
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => [styles.input, themed.input, styles.row, pressed ? themed.typing : null]}
        testID={testID}
      >
        <View style={styles.rowValue}>
          <Text style={[styles.rowWords, themed.ink]} numberOfLines={1} testID={`${testID}-value`}>
            {shown}
          </Text>
          <UpDownGlyph color={t.secondaryText} />
        </View>
      </Pressable>
      {open ? (
        <WhenPanel
          date={date ?? (time ? around : null)}
          time={time}
          around={around}
          onChange={onChange}
          onClose={() => setOpen(false)}
          testID={testID}
        />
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
  const themed = useThemedStyles(makeThemed);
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
              style={[styles.chip, !value ? [styles.chipOn, { backgroundColor: look.paper }] : themed.surface]}
              testID={`${testID}-ongoing`}
            >
              <Text style={[styles.chipWords, !value ? styles.chipWordsOn : themed.ink]}>Ongoing</Text>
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
  scrim: { flex: 1 },
  // The slide up is the frame's, the swipe's follow the sheet's own, so the two never write one transform.
  sheetFrame: { maxHeight: "92%" },
  sheet: {
    flexShrink: 1,
    minHeight: 0,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderCurve: "continuous",
  },
  // What's in it: `.sheet-up`'s padding and gap, its scroll shrinking with the sheet.
  content: { flexShrink: 1, minHeight: 0, paddingTop: 8, paddingHorizontal: 16, gap: 14 },
  // `.sheet-up.read`.
  reading: { gap: 18, paddingHorizontal: 20 },
  grab: { alignSelf: "center", width: 36, height: 5, borderRadius: 3 },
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
  sub: { marginTop: 2, fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20 },
  close: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  // v88's `.x-btn`: round 10, on the soft grey.
  smallClose: { borderRadius: 10, borderCurve: "continuous" },
  // It shrinks with the sheet when the keyboard is up, and scrolls, while the foot (Save) stays in sight under it.
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { gap: 14 },
  field: { gap: 6 },
  label: { fontFamily: FONTS.medium, fontSize: 16, lineHeight: 22 },
  input: {
    minHeight: 42,
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 10,
    fontFamily: FONTS.regular,
    fontSize: 18,
    lineHeight: 24,
  },
  pickField: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  placeholder: { fontFamily: FONTS.regular, fontSize: 18, lineHeight: 24 },
  amount: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 14,
  },
  amountRm: { fontFamily: FONTS.regular, fontSize: 18, lineHeight: 24 },
  amountInput: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 9,
    paddingHorizontal: 10,
    fontFamily: FONTS.semibold,
    fontSize: 26,
    lineHeight: 32,
    letterSpacing: -0.5,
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
  rowWords: { flexShrink: 1, fontFamily: FONTS.regular, fontSize: 18, lineHeight: 24 },
  // The Due date panel (board v103 `.wp58`): rows of 48, the mark, the words 17/22 (600 when chosen), the value 15/20
  // in ink-3 on the right, a 20 pt slot for the tick; a hairline over every row but the first, from 32 in.
  wp: { marginTop: 4 },
  wpInPlace: { marginTop: -4 },
  wpRow: { minHeight: WHEN_PANEL.row, flexDirection: "row", alignItems: "center", gap: WHEN_PANEL.gap },
  wpLine: {
    position: "absolute",
    left: WHEN_PANEL.lineFrom,
    right: 0,
    top: 0,
    height: 1,
  },
  wpWords: { flex: 1, minWidth: 0, fontFamily: FONTS.regular, fontSize: 17, lineHeight: 22 },
  wpWordsOn: { fontFamily: FONTS.semibold },
  wpValue: { flexShrink: 0, fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20 },
  wpEnd: { width: 20, alignItems: "center", justifyContent: "center" },
  // Time: the time in Medium ink, its remove a 32 by 44 target; or Add in the brand blue.
  wpTime: { minHeight: 44, justifyContent: "center" },
  wpTimeWords: { fontFamily: FONTS.medium, fontSize: 17, lineHeight: 22 },
  wpRemove: { width: 32, height: 44, marginLeft: -4, marginRight: -6, alignItems: "center", justifyContent: "center" },
  wpAdd: { height: 44, paddingHorizontal: 2, justifyContent: "center" },
  wpAddWords: { fontFamily: FONTS.medium, fontSize: 17, lineHeight: 22 },
  // The compact month on the page's colour: its name and arrows, then seven columns of 40 high days.
  cal: {
    paddingHorizontal: 8,
    paddingBottom: 8,
    borderRadius: 10,
    borderCurve: "continuous",
  },
  calHead: { height: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingLeft: 6 },
  calTitle: { fontFamily: FONTS.semibold, fontSize: 17, lineHeight: 22 },
  calArrows: { flexDirection: "row" },
  calArrow: { width: 44, height: 40, alignItems: "center", justifyContent: "center" },
  calWeek: { flexDirection: "row" },
  calLetter: {
    flex: 1,
    textAlign: "center",
    fontFamily: FONTS.medium,
    fontSize: 13,
    lineHeight: 24,
  },
  calDay: { flex: 1, height: 40, alignItems: "center", justifyContent: "center" },
  calDot: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  calDotOn: { backgroundColor: COLORS.brand },
  calNumber: { fontFamily: FONTS.regular, fontSize: 17, lineHeight: 22 },
  calToday: { fontFamily: FONTS.semibold },
  // White on the brand fill in both schemes (`--on-brand`).
  calNumberOn: { fontFamily: FONTS.semibold, color: ON_BRAND },
  chips: { flexDirection: "row", gap: 6, marginTop: 2 },
  readOnly: { fontFamily: FONTS.regular, fontSize: 18, lineHeight: 24 },
  deleteWord: { height: 44, alignItems: "center", justifyContent: "center" },
  deleteWords: { fontFamily: FONTS.medium, fontSize: 18, lineHeight: 24 },
  chip: {
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  // The app's own colour: Expenses' cyan paper, To-do's orange (`poc.html` tdSheet, `.td-theme`).
  chipOn: { backgroundColor: COLORS.paper },
  chipWords: { fontFamily: FONTS.medium, fontSize: 16, lineHeight: 22 },
  chipWordsOn: { color: ON_BRAND },
});

/**
 * The sheet's colours, one set per scheme (useThemedStyles): the sheet on the page's `--bg` over `--scrim`, its grabber in
 * `--line-strong`, Close and the fields on `--surface` (`--surface-2` while typed in, a `--c-over` ring when refused), the
 * labels in `--ink-2`, quiet words (a read-only value, a placeholder, `.sheet-sub`) in `--ink-3`, today's date in
 * `--brand-ink`.
 */
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    page: { backgroundColor: t.ink.bg },
    scrim: { backgroundColor: t.scrim },
    grab: { backgroundColor: t.ink.lineStrong },
    surface: { backgroundColor: t.ink.surface },
    surface2: { backgroundColor: t.ink.surface2 },
    input: { color: t.ink.ink, backgroundColor: t.ink.surface },
    typing: { backgroundColor: t.ink.surface2 },
    bad: { borderWidth: 1.5, borderColor: t.over },
    ink: { color: t.ink.ink },
    ink2: { color: t.ink.ink2 },
    secondary: { color: t.secondaryText },
    over: { color: t.over },
    brandInk: { color: t.brandInk },
  });

/** The Due date list's colours, which follow the scheme (B4's recipe, ui/tokens.ts useThemedStyles). */
const makeWhenThemed = (t: ThemeLook) =>
  StyleSheet.create({
    line: { backgroundColor: t.ink.line },
    ink: { color: t.ink.ink },
    secondary: { color: t.secondaryText },
  });
