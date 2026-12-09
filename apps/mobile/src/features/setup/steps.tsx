// The step kinds (docs/architecture/template-foundation.md section 1, `poc.html` SCREENS): the screens setup and "Change
// your numbers" both run. Their words come from config, and the flow around them says where the answer goes next.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Keyboard, Pressable, StyleSheet, TextInput, View } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";

import { formatValue } from "@storelah/shared/blocks/bind";
import { rmExact } from "@storelah/shared/money/values";
import { dayMonth, dayWord, type MonthDay, type Ymd } from "@storelah/shared/money/ymd";
import { readyAmounts, type ListRow } from "@storelah/shared/templates/setup";
import type { CurrencyCode } from "@storelah/shared/money/currency";

import { UndoRing, useUndo } from "@/features/shell/UndoRing";
import { useCurrency, useMoney } from "@/lib/currency";
import { PlusCircleGlyph, TrashGlyph } from "@/renderer/tree/icons";
import { EASE_PAGER } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import {
  BREAKDOWN,
  COLORS,
  FONTS,
  SUMMARY_BAR_DARK,
  UNDO_RING,
  useLookInk,
  useSchemed,
  useTheme,
  useThemedStyles,
  type ThemeLook,
} from "@/ui/tokens";

import { CurrencyPicker } from "./currency";
import { AmountField, DateField, DayField, Drawer, Field, FilledInput } from "./Drawer";
import {
  addRowProblem,
  DAY_CHOICES,
  DAY_LABELS,
  dayIndex,
  moneyState,
  amountDigits,
  editedAmount,
  onlyDigits,
  pressKey,
  rowsTotal,
  withCommas,
  type MoneyStep,
} from "./flow";
import {
  BoldLine,
  Cta,
  DottedTip,
  FlowScreen,
  FOOT_PAD,
  Hint,
  Keypad,
  MoneyField,
  ON_BRAND,
  Question,
  Tally,
  useFlowText,
  type TallyRow,
} from "./parts";
import { Wheel } from "./Wheel";

const rm = (n: number) => formatValue(n, "number");
/** A list's figures keep their sen, so a row says what it stores and the tally adds up to the sen. */
const exact = (n: number) => rmExact(Math.round(n * 100));

type Chrome = { onBack: () => void; step: number; steps: readonly string[] };

/** "What's your salary?": the amount on the number pad, checked as it's typed. */
export function MoneyScreen({
  chrome,
  title,
  sub,
  step,
  digits,
  onDigits,
  label,
  onCurrency,
  onNext,
}: {
  chrome: Chrome;
  title: string;
  sub?: string;
  step: Pick<MoneyStep, "id" | "answer" | "min" | "max" | "hint" | "title" | "kind">;
  digits: string;
  onDigits: (digits: string) => void;
  label: string;
  /** Setup's first salary: the currency row under the hint. A change of numbers has none, as the board's repeat and edit. */
  onCurrency?: (code: CurrencyCode) => void;
  onNext: (amount: number) => void;
}) {
  const { code } = useCurrency();
  const state = moneyState(step, digits, code);
  return (
    <FlowScreen
      {...chrome}
      testID="flow-money-screen"
      foot={<Cta label="Next" disabled={!state.ok} onPress={() => onNext(state.amount)} testID="flow-next" />}
    >
      <Question title={title} sub={sub} />
      <MoneyField shown={withCommas(digits)} bad={state.bad} label={label} />
      <Hint text={state.hint} bad={state.bad} testID="flow-hint" />
      {onCurrency ? <CurrencyPicker onPick={onCurrency} /> : null}
      <View style={styles.grow} />
      <Keypad onKey={(key) => onDigits(pressKey(digits, key))} />
    </FlowScreen>
  );
}

/** "When does it come in?": the day wheel, and what that day means. */
export function DayScreen({
  chrome,
  title,
  day,
  onDay,
  line,
  cta,
  onNext,
  loading = false,
  error = "",
}: {
  chrome: Chrome;
  title: string;
  day: MonthDay;
  onDay: (day: MonthDay) => void;
  line: string;
  cta: string;
  onNext: () => void;
  loading?: boolean;
  error?: string;
}) {
  const flow = useFlowText();
  return (
    <FlowScreen
      {...chrome}
      testID="flow-day-screen"
      foot={<Cta label={cta} onPress={onNext} loading={loading} testID="flow-next" />}
    >
      <Question title={title} />
      <Wheel
        labels={DAY_LABELS}
        start={dayIndex(day)}
        onPick={(i) => onDay(DAY_CHOICES[i])}
        label="Payday"
        testID="wheel-day"
      />
      <BoldLine text={line} style={[flow.sub, styles.picked]} testID="flow-picked" />
      {error ? <Hint text={error} bad center testID="flow-error" /> : null}
    </FlowScreen>
  );
}

/**
 * A commitment's drawer (board v127 SHEETS.commit): "Add a commitment" from the table's last row, with What, Amount and
 * Due, or a row's own (its name the title) with its What, Amount, Due and Ends, Save, and Remove in red under it
 * (`.btn-del`, removeCommit: at once, no Undo). Checked as Add or Save is pressed.
 */
function RowSheet({
  row,
  rows,
  noName,
  ends,
  around,
  floor,
  onSave,
  onRemove,
  onClose,
}: {
  /** The row opened, or null to add one. */
  row: ListRow | null;
  /** The list as it stands: a new name may not be on it already. */
  rows: readonly ListRow[];
  noName: string;
  /** The list keeps end dates. */
  ends: boolean;
  around: Ymd;
  /** It can't end before this. */
  floor?: Ymd;
  onSave: (row: ListRow) => void;
  /** Takes the opened row off the list. */
  onRemove: () => void;
  onClose: () => void;
}) {
  const stored = row ? Number(row.amount) : 0;
  // A stored amount with sen shows them, and is kept exactly unless it's edited.
  const sen = !Number.isInteger(stored);
  const [what, setWhat] = useState(row ? String(row.what) : "");
  const [digits, setDigits] = useState(row ? amountDigits(stored) : "");
  const [day, setDay] = useState<MonthDay>(row ? (row.day as MonthDay) : 1);
  const [until, setUntil] = useState<Ymd | null>(typeof row?.until === "string" ? row.until : null);
  const [problem, setProblem] = useState<{ field: string; text: string } | null>(null);
  const { unit } = useCurrency();
  const themed = useThemedStyles(makeThemed);
  const save = () => {
    if (!row) {
      const found = addRowProblem(rows, what, digits, noName, unit);
      if (found) return setProblem(found);
      return onSave({ what: what.trim(), amount: Number(digits), day });
    }
    // Its own name may stay; another row's may not be taken.
    const found = addRowProblem(
      rows.filter((r) => r !== row),
      what,
      digits,
      noName,
      unit,
    );
    if (found) return setProblem(found);
    if (until && floor && until < floor) return setProblem({ field: "until", text: "It can't end before it starts." });
    const { until: _gone, ...rest } = row;
    onSave({ ...rest, what: what.trim(), amount: editedAmount(stored, digits), day, ...(until ? { until } : {}) });
  };
  return (
    <Drawer title={row ? String(row.what) : "Add a commitment"} onClose={onClose} testID="row-sheet">
      <Field label="What">
        <FilledInput
          value={what}
          onChangeText={(text) => {
            setWhat(text);
            if (problem) setProblem(null);
          }}
          placeholder="Insurance"
          maxLength={24}
          autoComplete="off"
          autoFocus={!row}
          bad={problem?.field === "what"}
          accessibilityLabel="What"
          testID="row-what"
        />
      </Field>
      <Field label="Amount">
        <AmountField
          digits={digits}
          onChange={(next) => {
            setDigits(next);
            if (problem) setProblem(null);
          }}
          decimal={sen}
          placeholder="0"
          bad={problem?.field === "amount"}
          testID="row-amount"
        />
      </Field>
      <DayField label="Due" day={day} onChange={setDay} testID="row-day" />
      {ends && row ? (
        <DateField
          label="Ends"
          value={until}
          around={around}
          onChange={setUntil}
          ongoing
          bad={problem?.field === "until"}
          testID="row-until"
        />
      ) : null}
      <Hint text={problem?.text ?? ""} bad testID="row-hint" />
      <Cta label={row ? "Save" : "Add"} paper onPress={save} testID="row-save" />
      {row ? (
        <Pressable
          onPress={onRemove}
          accessibilityRole="button"
          accessibilityLabel="Remove"
          style={({ pressed }) => [styles.remove, pressed ? themed.surface : null]}
          testID="row-remove"
        >
          <Text style={[styles.removeWords, themed.over]}>Remove</Text>
        </Pressable>
      ) : null}
    </Drawer>
  );
}

/** The commitments table (board v127 `.ctab`): What takes the rest, then Amount, Due and the trash. */
export const CTAB = { amount: 116, due: 96, trash: 44, head: 32, row: 48, add: 52, foldMs: 200 } as const;

/** A row folding away (200 ms; at once under Reduce Motion), then `onFolded`. */
function FoldRow({ folding, onFolded, children }: { folding: boolean; onFolded: () => void; children: ReactNode }) {
  const reduced = useReducedMotion();
  const open = useSharedValue(1);
  useEffect(() => {
    if (!folding) return;
    if (reduced) return onFolded();
    open.set(
      withTiming(0, { duration: CTAB.foldMs, easing: EASE_PAGER }, (done) => {
        if (done) scheduleOnRN(onFolded);
      }),
    );
    // Once, as it starts folding.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folding]);
  const folded = useAnimatedStyle(() => ({ height: open.get() * CTAB.row, opacity: open.get() }));
  return <Animated.View style={[styles.fold, folded]}>{children}</Animated.View>;
}

type TallyPart = { label: string; figure: string };

/**
 * Salary − Commitments = Balance, read across (board v127 `.ctally`), held over Next: short, the total says "Short by"
 * in red.
 */
function CommitTally({ parts, bad }: { parts: readonly [TallyPart, TallyPart, TallyPart]; bad: boolean }) {
  const themed = useThemedStyles(makeThemed);
  const [first, out, total] = parts;
  return (
    <View
      style={[styles.ctally, themed.surface]}
      accessible
      accessibilityLabel={`${first.label} ${first.figure}, ${out.label} ${out.figure}, ${total.label} ${total.figure}`}
      testID="flow-tally"
    >
      {[first, null, out, null, total].map((part, k) =>
        part ? (
          <View key={k} style={[styles.ctallyPart, k === 4 ? styles.ctallyTotal : null]}>
            <Text style={[styles.ctallyLabel, themed.secondary, k === 4 && bad ? themed.over : null]} numberOfLines={1}>
              {part.label}
            </Text>
            <Text
              style={[
                styles.ctallyValue,
                k === 4 ? styles.ctallyValueTotal : null,
                themed.ink,
                k === 4 && bad ? themed.over : null,
              ]}
              tabular
              numberOfLines={1}
            >
              {part.figure}
            </Text>
          </View>
        ) : (
          <Text key={k} style={[styles.ctallySign, themed.secondary]}>
            {k === 1 ? "−" : "="}
          </Text>
        ),
      )}
    </View>
  );
}

/**
 * "Your monthly commitments" (board v127 SCREENS.commits): a table of What, Amount and Due (as an ordinal: 1st, 5th, Last
 * day), each row opening its drawer and its trash at the right; "+ Add a commitment" as the last row; the tally and Next
 * at the foot. A trash folds the row away and offers Undo on the undo ring, lifted over the tally; opening a row or Add
 * makes a delete still waiting for its Undo final, as leaving the screen does.
 */
export function ListScreen({
  chrome,
  title,
  sub,
  rows,
  onRows,
  noName,
  ends,
  around,
  floor,
  tally,
  allowShort,
  onNext,
  opened = -1,
  loading = false,
  error = "",
}: {
  chrome: Chrome;
  title: string;
  sub?: string;
  rows: readonly ListRow[];
  onRows: (rows: ListRow[]) => void;
  noName: string;
  ends: boolean;
  around: Ymd;
  floor?: Ymd;
  tally: { from: number; firstLabel: string; label: string; shortLabel: string };
  allowShort: boolean;
  onNext: () => void;
  /** The row whose own sheet opens with the list (a commitment preview's Expand, round 93); -1 for none. */
  opened?: number;
  /** Next has sent and waits for the answer. */
  loading?: boolean;
  /** What the engine said about the last try. */
  error?: string;
}) {
  const [editing, setEditing] = useState<number | null>(opened >= 0 ? opened : null);
  const [adding, setAdding] = useState(false);
  const [folding, setFolding] = useState<string | null>(null);
  const [footHeight, setFootHeight] = useState(0);
  const { bottom } = useSafeAreaInsets();
  const out = rowsTotal(rows);
  const left = tally.from - out;
  const short = left <= 0;
  const currency = useCurrency();
  const themed = useThemedStyles(makeThemed);
  const t = useTheme();
  const offerUndo = useUndo((s) => s.offerUndo);
  // The rows as they stand, for an Undo taken after they changed.
  const latest = useRef({ rows, onRows });
  useLayoutEffect(() => {
    latest.current = { rows, onRows };
  });
  // The Undo of the last delete, while its ring may still show.
  const pending = useRef<(() => void) | null>(null);
  const settle = () => {
    if (pending.current) useUndo.getState().withdraw(pending.current);
    pending.current = null;
  };
  // Leaving the screen makes a delete final: the ring is this screen's.
  useEffect(() => settle, []);

  const money = (n: number) => `${currency.prefix}${exact(n)}`;
  // A row is known by its name: names are unique on the list, and a change's rows are made afresh each time it draws.
  const dropped = (row: ListRow) => {
    setFolding(null);
    const now = latest.current.rows;
    const at = now.findIndex((r) => String(r.what) === String(row.what));
    if (at < 0) return;
    latest.current.onRows(now.filter((_, k) => k !== at));
    const undo = () => {
      pending.current = null;
      const back = [...latest.current.rows];
      back.splice(Math.min(at, back.length), 0, row);
      latest.current.onRows(back);
    };
    pending.current = undo;
    offerUndo(`${row.what} deleted`, undo);
  };
  const open = (i: number | "add") => {
    settle();
    if (i === "add") setAdding(true);
    else setEditing(i);
  };
  const parts = [
    { label: tally.firstLabel, figure: money(tally.from) },
    { label: "Commitments", figure: money(out) },
    { label: short ? tally.shortLabel : tally.label, figure: money(Math.abs(left)) },
  ] as const;
  // The ring's foot: 12 over the tally, which stands over Next in the foot (UndoRing adds its own 16).
  const ringAbove = footHeight + Math.max(bottom, FOOT_PAD) - (UNDO_RING.lift - RING_OVER_TALLY);
  return (
    <FlowScreen
      {...chrome}
      scroll
      testID="flow-list-screen"
      foot={
        <>
          <View
            style={styles.footStack}
            onLayout={(e) => setFootHeight(e.nativeEvent.layout.height)}
            testID="flow-list-foot"
          >
            <CommitTally parts={parts} bad={short} />
            <Cta label="Next" disabled={short && !allowShort} loading={loading} onPress={onNext} testID="flow-next" />
          </View>
          {footHeight ? <UndoRing above={ringAbove} /> : null}
        </>
      }
    >
      <Question title={title} sub={sub} />
      <View style={styles.ctab} testID="flow-list">
        <View style={[styles.ctabHead, themed.surface, themed.rowLine]} accessibilityElementsHidden>
          <Text style={[styles.headWords, styles.cellWhat, themed.secondary]} numberOfLines={1}>
            What
          </Text>
          <Text style={[styles.headWords, styles.cellAmount, themed.secondary]} numberOfLines={1}>
            {`Amount (${currency.symbol})`}
          </Text>
          <Text style={[styles.headWords, styles.cellDue, themed.secondary]} numberOfLines={1}>
            Due
          </Text>
          <View style={styles.cellTrash} />
        </View>
        {rows.map((row, i) => {
          const due = dayWord(row.day as MonthDay);
          return (
            <FoldRow key={String(row.what)} folding={folding === String(row.what)} onFolded={() => dropped(row)}>
              <Pressable
                onPress={() => open(i)}
                accessibilityRole="button"
                accessibilityLabel={`${row.what}, ${money(Number(row.amount))}, due on the ${due === "Last day" ? "last day" : due}`}
                style={({ pressed }) => [styles.crow, themed.rowLine, pressed ? themed.surface : null]}
                testID={`flow-row-${i}`}
              >
                <Text style={[styles.rowWords, styles.cellWhat, themed.ink]} numberOfLines={1}>
                  {String(row.what)}
                </Text>
                <Text style={[styles.rowWords, styles.cellAmount, themed.ink2]} tabular numberOfLines={1}>
                  {exact(Number(row.amount))}
                </Text>
                <Text
                  style={[styles.rowWords, styles.cellDue, themed.ink2]}
                  numberOfLines={1}
                  testID={`flow-row-${i}-due`}
                >
                  {due}
                </Text>
                <View style={styles.cellTrash} />
              </Pressable>
              <Pressable
                onPress={() => setFolding(String(row.what))}
                disabled={folding !== null}
                accessibilityRole="button"
                accessibilityLabel={`Delete ${row.what}`}
                style={({ pressed }) => [styles.trash, pressed ? themed.surface : null]}
                testID={`flow-row-${i}-delete`}
              >
                <TrashGlyph size={20} color={t.ink.ink3} />
              </Pressable>
            </FoldRow>
          );
        })}
        <Pressable
          onPress={() => open("add")}
          accessibilityRole="button"
          accessibilityLabel="Add a commitment"
          style={({ pressed }) => [styles.cadd, themed.rowLine, pressed ? themed.surface : null]}
          testID="flow-add"
        >
          <PlusCircleGlyph color={t.brandInk} />
          <Text style={[styles.caddWords, { color: t.brandInk }]}>Add a commitment</Text>
        </Pressable>
      </View>
      {error ? <Hint text={error} bad testID="flow-add-hint" /> : null}
      {adding || (editing !== null && rows[editing]) ? (
        <RowSheet
          row={adding ? null : rows[editing ?? -1]}
          rows={rows}
          noName={noName}
          ends={ends}
          around={around}
          floor={floor}
          onClose={() => {
            setAdding(false);
            setEditing(null);
          }}
          onSave={(row) => {
            onRows(adding ? [...rows, row] : rows.map((r, at) => (at === editing ? row : r)));
            setAdding(false);
            setEditing(null);
          }}
          onRemove={() => {
            onRows(rows.filter((_, at) => at !== editing));
            setEditing(null);
          }}
        />
      ) : null}
    </FlowScreen>
  );
}

/** The undo ring stands 12 over the tally (board v127 `--ur-lift`). */
const RING_OVER_TALLY = 12;

/** The save step's colours, from the theme (board `.amts`, `.money-field.other`, `.save-line`). */
const makeSaveLook = (t: ThemeLook) => ({
  amount: { backgroundColor: t.ink.surface },
  amountOn: { backgroundColor: t.brand },
  amountWords: { color: t.ink.ink },
  amountWordsOn: { color: ON_BRAND },
  other: { backgroundColor: t.ink.surface },
  otherOn: { borderColor: t.brand },
  otherBad: { borderColor: t.over },
  otherWords: { color: t.ink.ink },
  placeholder: t.secondaryText,
  sym: { color: t.secondaryText },
  line: { color: t.ink.ink2 },
  lineStrong: { color: t.ink.ink },
  lineBad: { color: t.over },
});

/**
 * "How much do you want to save?" (board SCREENS.save, the founder's savings model): ready amounts from what is left
 * after commitments as radios, two to a row, or another typed in "Other amount"; under them, only when it is more than
 * what is left, a red line says so (round 95: no share line). Next waits for an amount that fits. Never a percentage.
 * The Other amount field has no ring while typed in (round 97, the caret shows it); a typed amount rings it in brand
 * blue (`.money-field.other.on`), red when it is too much.
 */
export function SaveScreen({
  chrome,
  title,
  sub,
  left,
  shares,
  save,
  onSave,
  onNext,
  cta = "Next",
  loading = false,
  error = "",
}: {
  chrome: Chrome;
  title: string;
  sub?: string;
  /** What is left after commitments, in whole units of the app's currency. */
  left: number;
  shares: readonly number[];
  /** The amount picked or typed, or null before any. */
  save: number | null;
  onSave: (save: number | null) => void;
  onNext: () => void;
  cta?: string;
  loading?: boolean;
  error?: string;
}) {
  const { currency, amount } = useMoney();
  const look = useThemedStyles(makeSaveLook);
  const t = useTheme();
  const ready = readyAmounts(left, shares);
  const typed = save !== null && !ready.includes(save);
  const [digits, setDigits] = useState(typed && save !== null ? String(save) : "");
  const over = save !== null && save > left;
  // Round 95 (the founder, on "26% of what's left · RM 2,570 to spend": "Not needed."): only the over-the-limit line.
  const line = over ? `More than the ${amount(left)} left after commitments.` : "";
  return (
    <FlowScreen
      {...chrome}
      scroll
      endInSight
      testID="flow-save-screen"
      foot={<Cta label={cta} disabled={save === null || over} loading={loading} onPress={onNext} testID="flow-next" />}
    >
      {error ? <Hint text={error} bad testID="flow-save-error" /> : null}
      <Question title={title} sub={sub} />
      <View style={styles.amounts} accessibilityRole="radiogroup" accessibilityLabel="Savings each month">
        {ready.map((option) => {
          const on = save === option && !typed;
          return (
            <PressableScale
              key={option}
              onPress={() => {
                Keyboard.dismiss();
                setDigits("");
                onSave(option);
              }}
              accessibilityRole="radio"
              accessibilityLabel={amount(option)}
              accessibilityState={{ checked: on }}
              haptic="selection"
              style={[styles.amount, look.amount, on ? look.amountOn : null]}
              testID={`flow-save-${option}`}
            >
              <Text style={[styles.amountWords, look.amountWords, on ? look.amountWordsOn : null]} tabular>
                {amount(option)}
              </Text>
            </PressableScale>
          );
        })}
      </View>
      <View style={[styles.other, look.other, over && typed ? look.otherBad : typed ? look.otherOn : null]}>
        {digits ? <Text style={[styles.otherSym, look.sym]}>{currency.prefix.trim()}</Text> : null}
        <TextInput
          value={withCommas(digits)}
          onChangeText={(text) => {
            const next = onlyDigits(text).slice(0, 7);
            setDigits(next);
            onSave(next ? Number(next) : null);
          }}
          placeholder="Other amount"
          placeholderTextColor={look.placeholder}
          selectionColor={t.brandInk}
          cursorColor={t.brandInk}
          keyboardAppearance={t.keyboard}
          keyboardType="number-pad"
          returnKeyType="done"
          accessibilityLabel={`Other amount in ${currency.unit}`}
          style={[styles.otherInput, look.otherWords]}
          testID="flow-save-other"
        />
      </View>
      {line ? (
        <BoldLine text={line} style={[styles.saveLine, styles.saveLineBad, look.lineBad]} testID="flow-save-line" />
      ) : null}
    </FlowScreen>
  );
}

/** "How much of the RM 1,270 do you want to keep?": the choices, and Keep and Spend on a bar. */
export function PercentScreen({
  chrome,
  title,
  options,
  labels,
  left,
  keep,
  onKeep,
  onNext,
  cta = "Next",
  loading = false,
  error = "",
}: {
  chrome: Chrome;
  title: string;
  options: readonly number[];
  labels: readonly string[];
  left: number;
  keep: number;
  onKeep: (keep: number) => void;
  onNext: () => void;
  cta?: string;
  loading?: boolean;
  error?: string;
}) {
  const reduced = useReducedMotion();
  const share = useSharedValue(keep);
  useEffect(() => {
    share.set(reduced ? keep : withTiming(keep, { duration: 300 }));
  }, [keep, reduced, share]);
  const keepBar = useAnimatedStyle(() => ({ flexGrow: Math.max(share.get(), 6) }));
  const spendBar = useAnimatedStyle(() => ({ flexGrow: 100 - share.get() }));
  const amount = Math.round((left * keep) / 100);
  const themed = useThemedStyles(makeThemed);
  return (
    <FlowScreen
      {...chrome}
      testID="flow-percent-screen"
      foot={<Cta label={cta} loading={loading} onPress={onNext} testID="flow-next" />}
    >
      {error ? <Hint text={error} bad testID="flow-percent-error" /> : null}
      <Question title={title} />
      <View style={styles.seg} accessibilityRole="radiogroup" accessibilityLabel={labels[0]}>
        {options.map((option) => (
          <PressableScale
            key={option}
            onPress={() => onKeep(option)}
            accessibilityRole="radio"
            accessibilityLabel={`${option}%`}
            accessibilityState={{ selected: keep === option }}
            haptic="selection"
            style={[styles.segOne, keep === option ? styles.segOn : themed.surface]}
            testID={`flow-keep-${option}`}
          >
            <Text style={[styles.segWords, keep === option ? styles.segWordsOn : themed.ink]}>{`${option}%`}</Text>
          </PressableScale>
        ))}
      </View>
      <View>
        <View style={styles.hbar} accessibilityElementsHidden>
          <Animated.View style={[styles.hbarPart, styles.hbarKeep, keepBar]} />
          <Animated.View style={[styles.hbarPart, styles.hbarSpend, spendBar]} />
        </View>
        <View style={styles.hkey}>
          <KeyRow color={COLORS.b3} label={labels[0]} value={rm(amount)} />
          <KeyRow color={COLORS.b2} label={labels[1]} value={rm(left - amount)} />
        </View>
      </View>
    </FlowScreen>
  );
}

function KeyRow({ color, label, value }: { color: string; label: string; value: string }) {
  const themed = useThemedStyles(makeThemed);
  return (
    <View style={styles.keyRow}>
      <View style={[styles.keySwatch, { backgroundColor: color }]} />
      <Text style={[styles.keyLabel, themed.ink]}>{label}</Text>
      <Text style={[styles.keyValue, themed.ink]} tabular>
        {value}
      </Text>
    </View>
  );
}

/** "You can spend RM 33 a day until your next payday", with a small tally. */
export function SummaryScreen({
  chrome,
  lead,
  figure,
  unit,
  tip,
  rows,
  cta,
  onStart,
  loading,
  error,
}: {
  chrome: Chrome;
  lead: string;
  figure: string;
  unit?: string;
  tip: string;
  rows: readonly TallyRow[];
  cta: string;
  onStart: () => void;
  loading: boolean;
  error: string;
}) {
  const flow = useFlowText();
  const themed = useThemedStyles(makeThemed);
  return (
    <FlowScreen
      {...chrome}
      testID="flow-summary-screen"
      foot={<Cta label={cta} onPress={onStart} loading={loading} testID="flow-start" />}
    >
      <View style={styles.ready}>
        <Text style={flow.sub}>{lead}</Text>
        <Text style={[styles.big, themed.ink]} tabular numberOfLines={1} adjustsFontSizeToFit testID="flow-figure">
          {figure}
        </Text>
        {unit ? <DottedTip words={unit} tip={tip} testID="flow-tip" /> : null}
      </View>
      <Tally rows={rows} testID="flow-summary" />
      {error ? <Hint text={error} bad center testID="flow-error" /> : null}
    </FlowScreen>
  );
}

/** A part of the month's bar and its key row: commitments, savings or spending, by its tone. */
export type NumbersPart = { label: string; amount: number; tone: "commit" | "save" | "spend" };

/**
 * "Your numbers" (`poc.html` v69 SCREENS.summary): each month's salary as one bar of commitments, savings and spending
 * under a bracket naming the salary, with a key row for each; this pay month in words, its dates and the sum; then the
 * daily rate, and Start at the foot. One page, read top to bottom.
 */
export function NumbersScreen({
  chrome,
  title,
  barTitle,
  over,
  parts,
  say,
  sub,
  calc,
  lead,
  figure,
  unit,
  cta,
  onStart,
  loading,
  error,
}: {
  chrome: Chrome;
  title: string;
  barTitle: string;
  over: string;
  parts: readonly NumbersPart[];
  say: string;
  sub: string;
  calc: string;
  lead: string;
  figure: string;
  unit?: string;
  cta: string;
  onStart: () => void;
  loading: boolean;
  error: string;
}) {
  const look = useLookInk();
  const t = useTheme();
  const flow = useFlowText();
  const themed = useThemedStyles(makeThemed);
  const money = useMoney();
  // Commitments in the board's slate `--cal-commit` (round 57's look C, as Salary breakdown's); savings in the app's
  // colour and spending in `--cal-spend`, which dark draws as the board's `--sum-save` and `--sum-spend`.
  const commit = useSchemed(BREAKDOWN).commit;
  const color = (tone: NumbersPart["tone"]) =>
    tone === "commit"
      ? commit
      : tone === "save"
        ? t.dark
          ? SUMMARY_BAR_DARK.save
          : look.accent
        : t.dark
          ? SUMMARY_BAR_DARK.spend
          : COLORS.calSpend;
  const shown = parts.filter((p) => p.amount > 0);
  return (
    <FlowScreen
      {...chrome}
      scroll
      testID="flow-summary-screen"
      foot={<Cta label={cta} onPress={onStart} loading={loading} testID="flow-start" />}
    >
      <Question title={title} />
      <View style={[styles.numbersCard, themed.surface]} testID="flow-numbers-month">
        <Text style={[styles.numbersTitle, themed.ink2]}>{barTitle}</Text>
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel={`${over}: ${parts.map((p) => `${p.label} ${money.format(p.amount, "rm")}`).join(", ")}`}
          style={styles.salary}
        >
          <View style={styles.span}>
            <View style={[styles.spanLine, themed.spanLine, styles.spanLeft]} />
            <Text style={[styles.spanWords, themed.secondary]} numberOfLines={1}>
              {over}
            </Text>
            <View style={[styles.spanLine, themed.spanLine, styles.spanRight]} />
          </View>
          <View style={styles.salaryBar}>
            {shown.map((p) => (
              <View
                key={p.label}
                style={[styles.salaryPart, { flexGrow: p.amount, backgroundColor: color(p.tone) }]}
                testID={`flow-part-${p.tone}`}
              />
            ))}
          </View>
        </View>
        <View style={styles.salaryKey} testID="flow-summary">
          {parts.map((p) => (
            <View key={p.label} style={styles.salaryRow}>
              <View style={styles.salaryName}>
                <View style={[styles.salarySwatch, { backgroundColor: color(p.tone) }]} />
                <Text style={[styles.salaryLabel, themed.ink2]}>{p.label}</Text>
              </View>
              <Text style={[styles.salaryValue, themed.ink]} tabular>
                {money.format(p.amount, "rm")}
              </Text>
            </View>
          ))}
        </View>
      </View>
      <View style={[styles.numbersCard, themed.surface]} testID="flow-numbers-pay-month">
        <BoldLine text={say} style={[styles.say, themed.ink]} />
        <Text style={[styles.when, themed.secondary]} tabular>
          {sub}
        </Text>
        {calc ? (
          <Text style={[styles.calc, themed.calc]} tabular>
            {calc}
          </Text>
        ) : null}
      </View>
      <View style={styles.rate}>
        <Text style={flow.sub}>{lead}</Text>
        <Text style={[styles.big, themed.ink]} tabular numberOfLines={1} adjustsFontSizeToFit testID="flow-figure">
          {figure}
        </Text>
        {unit ? <Text style={flow.sub}>{unit}</Text> : null}
      </View>
      {error ? <Hint text={error} bad center testID="flow-error" /> : null}
    </FlowScreen>
  );
}

/** A pay month's dates and length, for a figure's tap detail. */
export const rangeWords = (from: Ymd, to: Ymd, days: number) => `${dayMonth(from)} – ${dayMonth(to)}, ${days} days`;

const styles = StyleSheet.create({
  grow: { flex: 1 },
  picked: { textAlign: "center", paddingHorizontal: 12 },
  // `.ctab`: the page's full width, a 32 grey header strip, 48 rows on hairlines.
  ctab: { marginHorizontal: -16 },
  ctabHead: { flexDirection: "row", alignItems: "center", height: CTAB.head, borderBottomWidth: 1 },
  headWords: { fontFamily: FONTS.medium, fontSize: 15, lineHeight: 20 },
  cellWhat: { flex: 1, minWidth: 0, paddingLeft: 16, paddingRight: 12 },
  cellAmount: { width: CTAB.amount, paddingHorizontal: 12, textAlign: "right" },
  cellDue: { width: CTAB.due, paddingHorizontal: 12 },
  cellTrash: { width: CTAB.trash },
  fold: { height: CTAB.row, overflow: "hidden" },
  crow: { flexDirection: "row", alignItems: "center", height: CTAB.row, borderBottomWidth: 1 },
  rowWords: { fontFamily: FONTS.regular, fontSize: 18, lineHeight: 24 },
  // `.cdel`: a 44 target over the fourth column, 4 in from the right, Lucide's trash-2 in the quiet ink.
  trash: {
    position: "absolute",
    top: 0,
    right: 4,
    width: CTAB.trash,
    height: CTAB.row - 1,
    alignItems: "center",
    justifyContent: "center",
  },
  // `.cadd`: the last row, 52 high, a plus-circle 10 before its words in the brand's blue.
  cadd: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    height: CTAB.add,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
  },
  caddWords: { fontFamily: FONTS.medium, fontSize: 18, lineHeight: 24 },
  // A row's Remove (board `.btn-del`): 44 tall, a pill, 500 18 in the over red.
  remove: { height: 44, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  removeWords: { fontFamily: FONTS.medium, fontSize: 18, lineHeight: 24 },
  // The foot's tally over Next, 12 apart (`.foot` gap).
  footStack: { gap: 12 },
  // `.ctally`: read across, 12 by 16 in, round 20 on the soft grey; each part its label over its figure.
  ctally: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 20,
  },
  ctallyPart: { gap: 2, minWidth: 0, flexShrink: 1 },
  ctallyTotal: { alignItems: "flex-end" },
  ctallyLabel: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18 },
  ctallyValue: { fontFamily: FONTS.medium, fontSize: 18, lineHeight: 24 },
  ctallyValueTotal: { fontFamily: FONTS.semibold },
  ctallySign: { fontFamily: FONTS.regular, fontSize: 18, lineHeight: 24 },
  // `.amts`: two to a row, 8 apart; each 60 high, round 16, 600 20/26.
  amounts: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  amount: {
    flexBasis: "48%",
    flexGrow: 1,
    height: 60,
    borderRadius: 16,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  amountWords: { fontFamily: FONTS.semibold, fontSize: 20, lineHeight: 26, letterSpacing: -0.3 },
  // `.money-field.other`: 60 high, 16 in, round 16; its ring 2 in the brand (red when it's too much) while it's in use.
  other: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 60,
    paddingHorizontal: 16,
    borderRadius: 16,
    borderCurve: "continuous",
    borderWidth: 2,
    borderColor: "transparent",
  },
  otherSym: { fontFamily: FONTS.regular, fontSize: 20, lineHeight: 26 },
  otherInput: { flex: 1, fontFamily: FONTS.semibold, fontSize: 20, lineHeight: 26, letterSpacing: -0.3, padding: 0 },
  // `.save-line`: at least 22 high, the secondary ink, its figures 600 in the page's; red and 500 when it's too much.
  saveLine: { minHeight: 22, fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 },
  saveLineBad: { fontFamily: FONTS.medium },
  seg: { flexDirection: "row", gap: 8 },
  segOne: {
    flex: 1,
    height: 52,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  segOn: { backgroundColor: COLORS.brand },
  segWords: { fontFamily: FONTS.semibold, fontSize: 18, lineHeight: 24 },
  segWordsOn: { color: ON_BRAND },
  hbar: { flexDirection: "row", gap: 2, height: 40 },
  hbarPart: { minWidth: 6, flexBasis: 0, borderRadius: 8 },
  // The sky scale's steps 3 and 2, the same values in dark (`b3Dark`, `b2Dark`).
  hbarKeep: { backgroundColor: COLORS.b3 },
  hbarSpend: { backgroundColor: COLORS.b2 },
  hkey: { gap: 6, marginTop: 12 },
  keyRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  keySwatch: { width: 12, height: 12, borderRadius: 3 },
  keyLabel: { flex: 1, fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 },
  keyValue: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 },
  ready: { gap: 4, alignItems: "center", paddingTop: 72, paddingHorizontal: 8, paddingBottom: 8 },
  // "Your numbers": cards on the card grey, 16 in (`.sum .card`).
  numbersCard: { padding: 16, borderRadius: 20, borderCurve: "continuous" },
  numbersTitle: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 },
  // `.sal`: 12 under the title; its bracket a light line over the whole bar, the salary on it, ticks down at its ends.
  salary: { marginTop: 12 },
  span: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  spanLine: { flex: 1, height: 10, marginTop: 9, borderTopWidth: 1 },
  spanLeft: { borderLeftWidth: 1, borderTopLeftRadius: 4 },
  spanRight: { borderRightWidth: 1, borderTopRightRadius: 4 },
  spanWords: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18 },
  salaryBar: { flexDirection: "row", gap: 2, height: 14, marginTop: 2, borderRadius: 7, overflow: "hidden" },
  salaryPart: { flexBasis: 0, minWidth: 4, height: "100%" },
  // `.sal-key`: 14 under the bar, rows 8 apart, a 10 pt rounded square, the name and the amount.
  salaryKey: { gap: 8, marginTop: 14 },
  salaryRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  salaryName: { flexDirection: "row", alignItems: "center", gap: 8 },
  salarySwatch: { width: 10, height: 10, borderRadius: 3 },
  salaryLabel: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 },
  salaryValue: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 },
  // `.spm`: what the pay month has, its dates 2 under it, then the sum under a hairline 12 below.
  say: { fontFamily: FONTS.regular, fontSize: 20, lineHeight: 26, fontVariant: ["tabular-nums"] },
  when: { marginTop: 2, fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18 },
  calc: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    fontFamily: FONTS.regular,
    fontSize: 16,
    lineHeight: 22,
  },
  // `.srate`: 28 under the cards (inside the screen's gap of 16), centred: the label, the rate, "a day".
  rate: { alignItems: "center", gap: 2, paddingTop: 28, paddingBottom: 4 },
  big: { fontFamily: FONTS.semibold, fontSize: 64, lineHeight: 70, letterSpacing: -2 },
});

// Colour only, one set per scheme (useThemedStyles): the lists, fields and cards on `--surface` with `--line` between
// rows, the bracket's `--line-strong`, the inks and `--c-over` on a refused field.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    surface: { backgroundColor: t.ink.surface },
    rowLine: { borderBottomColor: t.ink.line },
    over: { color: t.over },
    ink: { color: t.ink.ink },
    ink2: { color: t.ink.ink2 },
    secondary: { color: t.secondaryText },
    spanLine: { borderColor: t.ink.lineStrong },
    calc: { borderTopColor: t.ink.line, color: t.ink.ink2 },
  });
