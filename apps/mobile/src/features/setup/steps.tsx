// The step kinds (docs/architecture/template-foundation.md section 1, `poc.html` SCREENS): the screens setup and "Change
// your numbers" both run. Their words come from config, and the flow around them says where the answer goes next.
import { useEffect, useState } from "react";
import { Keyboard, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";

import { formatValue } from "@storelah/shared/blocks/bind";
import { rmExact } from "@storelah/shared/money/values";
import { dayMonth, dayWord, type MonthDay, type Ymd } from "@storelah/shared/money/ymd";
import { readyAmounts, type ListRow } from "@storelah/shared/templates/setup";
import type { CurrencyCode } from "@storelah/shared/money/currency";

import { useCurrency, useMoney } from "@/lib/currency";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import {
  BREAKDOWN,
  COLORS,
  FONTS,
  SUMMARY_BAR_DARK,
  useLookInk,
  useSchemed,
  useTheme,
  useThemedStyles,
  type ThemeLook,
} from "@/ui/tokens";

import { CurrencyPicker } from "./currency";
import { AmountField, DateField, DayField, Drawer, Field } from "./Drawer";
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
  rowLine,
  rowsTotal,
  withCommas,
  type MoneyStep,
} from "./flow";
import {
  BoldLine,
  Cta,
  DottedTip,
  FlowScreen,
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

type Chrome = { onBack: () => void; step: number; total: number };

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

/** Tapping a row: its Amount, On and Ends. */
function RowSheet({
  row,
  ends,
  around,
  floor,
  onSave,
  onClose,
}: {
  row: ListRow;
  /** The list keeps end dates. */
  ends: boolean;
  around: Ymd;
  /** It can't end before this. */
  floor?: Ymd;
  onSave: (row: ListRow) => void;
  onClose: () => void;
}) {
  const stored = Number(row.amount);
  // A stored amount with sen shows them, and is kept exactly unless it's edited.
  const sen = !Number.isInteger(stored);
  const [digits, setDigits] = useState(amountDigits(stored));
  const [day, setDay] = useState<MonthDay>(row.day as MonthDay);
  const [until, setUntil] = useState<Ymd | null>(typeof row.until === "string" ? row.until : null);
  const [problem, setProblem] = useState<{ field: string; text: string } | null>(null);
  const { unit } = useCurrency();
  const save = () => {
    if (digits === "" || Number(digits) < 1)
      return setProblem({ field: "amount", text: `Enter an amount in ${unit}.` });
    if (until && floor && until < floor) return setProblem({ field: "until", text: "It can't end before it starts." });
    const { until: _gone, ...rest } = row;
    onSave({ ...rest, amount: editedAmount(stored, digits), day, ...(until ? { until } : {}) });
  };
  return (
    <Drawer title={String(row.what)} onClose={onClose} testID="row-sheet">
      <Field label="Amount">
        <AmountField
          digits={digits}
          onChange={setDigits}
          decimal={sen}
          bad={problem?.field === "amount"}
          testID="row-amount"
        />
      </Field>
      <DayField label="On" day={day} onChange={setDay} testID="row-day" />
      {ends ? (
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
      <Cta label="Save" paper onPress={save} testID="row-save" />
    </Drawer>
  );
}

/** "Your monthly commitments": the list, a row to add, and the tally down to Left. */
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
  const [what, setWhat] = useState("");
  const [digits, setDigits] = useState("");
  const [day, setDay] = useState<MonthDay>(1);
  const [picking, setPicking] = useState(false);
  const [editing, setEditing] = useState<number | null>(opened >= 0 ? opened : null);
  const [problem, setProblem] = useState<{ field: "what" | "amount"; text: string } | null>(null);
  const out = rowsTotal(rows);
  const left = tally.from - out;
  const short = left <= 0;
  const currency = useCurrency();
  const t = useTheme();
  const flow = useFlowText();
  const themed = useThemedStyles(makeThemed);

  const add = () => {
    const found = addRowProblem(rows, what, digits, noName, currency.unit);
    if (found) return setProblem(found);
    onRows([...rows, { what: what.trim(), amount: Number(digits), day }]);
    setWhat("");
    setDigits("");
    setProblem(null);
    Keyboard.dismiss();
  };
  const lines: TallyRow[] = [
    { label: tally.firstLabel, value: rm(tally.from) },
    { label: "Commitments", value: `− ${exact(out)}` },
    { label: short ? tally.shortLabel : tally.label, value: exact(Math.abs(left)), total: true },
  ];
  return (
    <FlowScreen
      {...chrome}
      scroll
      endInSight
      testID="flow-list-screen"
      foot={<Cta label="Next" disabled={short && !allowShort} loading={loading} onPress={onNext} testID="flow-next" />}
    >
      <Question title={title} sub={sub} />
      <ScrollView style={[styles.list, themed.surface]} keyboardShouldPersistTaps="handled" testID="flow-list">
        {rows.map((row, i) => (
          <Pressable
            key={String(row.what)}
            onPress={() => setEditing(i)}
            accessibilityRole="button"
            accessibilityLabel={`${row.what}, ${currency.prefix}${exact(Number(row.amount))}`}
            style={[styles.row, i === rows.length - 1 ? null : [styles.rowLine, themed.rowLine]]}
            testID={`flow-row-${i}`}
          >
            <View style={styles.rowText}>
              <Text style={flow.body} numberOfLines={1}>
                {String(row.what)}
              </Text>
              <Text style={[styles.rowDay, themed.secondary]} numberOfLines={1}>
                {rowLine(row.day as MonthDay, typeof row.until === "string" ? row.until : null)}
              </Text>
            </View>
            <Text style={flow.body} tabular>
              {exact(Number(row.amount))}
            </Text>
            <PressableScale
              onPress={() => onRows(rows.filter((_, at) => at !== i))}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${row.what}`}
              style={styles.remove}
              testID={`flow-row-${i}-remove`}
            >
              <Icon name="close" size={16} tone="ink3" />
            </PressableScale>
          </Pressable>
        ))}
      </ScrollView>
      <View style={styles.addRow}>
        <TextInput
          value={what}
          onChangeText={(t) => {
            setWhat(t);
            if (problem) setProblem(null);
          }}
          placeholder="What"
          placeholderTextColor={t.secondaryText}
          keyboardAppearance={t.keyboard}
          maxLength={24}
          accessibilityLabel="What"
          style={[styles.addInput, themed.input, styles.addWhat, problem?.field === "what" ? themed.addBad : null]}
          testID="flow-add-what"
        />
        <TextInput
          value={withCommas(digits)}
          onChangeText={(t) => {
            setDigits(onlyDigits(t));
            if (problem) setProblem(null);
          }}
          placeholder={currency.symbol}
          placeholderTextColor={t.secondaryText}
          keyboardAppearance={t.keyboard}
          keyboardType="number-pad"
          accessibilityLabel={`Amount in ${currency.unit}`}
          style={[styles.addInput, themed.input, styles.addAmount, problem?.field === "amount" ? themed.addBad : null]}
          testID="flow-add-amount"
        />
        <Pressable
          onPress={() => setPicking(true)}
          accessibilityRole="button"
          accessibilityLabel={`Day of the month, ${dayWord(day)}`}
          style={[styles.addInput, themed.input, styles.addDay]}
          testID="flow-add-day"
        >
          <Text style={flow.body} numberOfLines={1}>
            {dayWord(day)}
          </Text>
          <Icon name="chevronDown" size={14} tone="ink" />
        </Pressable>
        <PressableScale
          onPress={add}
          accessibilityRole="button"
          accessibilityLabel="Add"
          style={styles.addGo}
          testID="flow-add"
        >
          <Icon name="add" size={20} tone="onStrong" strokeWidth={2} />
        </PressableScale>
      </View>
      <Hint text={problem?.text ?? error} bad={!!problem || !!error} testID="flow-add-hint" />
      <View style={styles.tallyEnd}>
        <Tally rows={lines} bad={short} testID="flow-tally" />
      </View>
      {picking ? (
        <Drawer title="Day of the month" onClose={() => setPicking(false)} testID="day-sheet">
          <Wheel
            labels={DAY_LABELS}
            start={dayIndex(day)}
            onPick={(i) => setDay(DAY_CHOICES[i])}
            label="Day of the month"
            testID="wheel-add-day"
          />
          <Cta label="Done" paper onPress={() => setPicking(false)} testID="day-done" />
        </Drawer>
      ) : null}
      {editing !== null && rows[editing] ? (
        <RowSheet
          row={rows[editing]}
          ends={ends}
          around={around}
          floor={floor}
          onClose={() => setEditing(null)}
          onSave={(row) => {
            onRows(rows.map((r, at) => (at === editing ? row : r)));
            setEditing(null);
          }}
        />
      ) : null}
    </FlowScreen>
  );
}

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
 * after commitments as radios, two to a row, or another typed in "Other amount"; under them its share of what is left and
 * what that leaves to spend, or in red that it is more than what is left. Next waits for an amount that fits. Never a
 * percentage to pick: the share is only said.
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
  const [focused, setFocused] = useState(false);
  const over = save !== null && save > left;
  const line =
    save === null
      ? ""
      : over
        ? `More than the ${amount(left)} left after commitments.`
        : `**${left > 0 ? Math.round((save / left) * 100) : 0}%** of what's left · **${amount(left - save)}** to spend`;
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
      <View style={[styles.other, look.other, over && typed ? look.otherBad : focused || typed ? look.otherOn : null]}>
        {digits ? <Text style={[styles.otherSym, look.sym]}>{currency.prefix.trim()}</Text> : null}
        <TextInput
          value={withCommas(digits)}
          onChangeText={(text) => {
            const next = onlyDigits(text).slice(0, 7);
            setDigits(next);
            onSave(next ? Number(next) : null);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder="Other amount"
          placeholderTextColor={look.placeholder}
          keyboardAppearance={t.keyboard}
          keyboardType="number-pad"
          returnKeyType="done"
          accessibilityLabel={`Other amount in ${currency.unit}`}
          style={[styles.otherInput, look.otherWords]}
          testID="flow-save-other"
        />
      </View>
      <BoldLine
        text={line}
        style={[styles.saveLine, over ? [styles.saveLineBad, look.lineBad] : look.line]}
        testID="flow-save-line"
      />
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
        <Text style={[styles.calc, themed.calc]} tabular>
          {calc}
        </Text>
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
  list: {
    flexGrow: 0,
    flexShrink: 1,
    minHeight: 120,
    maxHeight: 300,
    borderRadius: 20,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6, paddingLeft: 16, paddingRight: 6 },
  rowLine: { borderBottomWidth: 1 },
  rowText: { flex: 1, minWidth: 0 },
  rowDay: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18 },
  remove: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  addRow: { flexDirection: "row", gap: 6 },
  addInput: {
    minHeight: 42,
    justifyContent: "center",
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 10,
    fontFamily: FONTS.regular,
    fontSize: 18,
    lineHeight: 24,
  },
  addWhat: { flex: 1.4, minWidth: 0 },
  addAmount: { flex: 1, minWidth: 0 },
  addDay: { width: 70, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingRight: 6 },
  addGo: { width: 40, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: COLORS.brand },
  tallyEnd: { marginTop: "auto" },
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
    input: { color: t.ink.ink, backgroundColor: t.ink.surface },
    addBad: { borderWidth: 1.5, borderColor: t.over },
    ink: { color: t.ink.ink },
    ink2: { color: t.ink.ink2 },
    secondary: { color: t.secondaryText },
    spanLine: { borderColor: t.ink.lineStrong },
    calc: { borderTopColor: t.ink.line, color: t.ink.ink2 },
  });
