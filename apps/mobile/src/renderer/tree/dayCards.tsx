// `dayCards`: what's on the date picked (`poc.html` calSummary, calItemCard, spentCard): its date over the cards, then a
// white card per item, opening in place to its details, one at a time. Then what was spent, opening in place the same
// way into a row per thing bought, each opening its own entry; or "Nothing spent". With `total` (v69), every thing
// bought is listed with no fold, over one line of what they came to: "Total spent" with its sign and amount. With
// `commitTotal` (v70 commitCard), the day's commitments are one card the same way, after money in's: a row each ("To
// Mum … RM 300"), opening in place to its On, From and Until, over "Total commitments". Revision 1's Spent went to the
// day on Daily spending instead (`spentTap`).
//
// With `in: "sheet"` (revision 8, `poc.html` v88 SHEETS["exp-day"], calDayBody, moneyCard, commitCard, spentCard), the
// day opens in its sheet (daySheet.tsx) once tapped: money in as one card, each row's amount behind the eye ("RM" and a
// bar) unless shown, over "● Total salary" when every row is the salary, else "● Total money in"; the commitments' card
// over "● Total commitments"; every entry bought that day over "● Total spent", each opening its preview and coming back
// to the sheet; "Nothing spent" (today: "Nothing spent yet"); a day that can't have spending with nothing on it,
// "Nothing on this day". Money in's and the commitments' rows open their details in place, one at a time.
import { useContext, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { fillText, formatValue, resolve, type BindScope } from "@storelah/shared/blocks/bind";
import type { BlockRow } from "@storelah/shared/records/component-data";
import { currencyOf } from "@storelah/shared/money/currency";
import { dayWord, type MonthDay } from "@storelah/shared/money/ymd";
import { moneyTotalWords } from "@storelah/shared/render/calendar";
import { shownValue, type TableField } from "@storelah/shared/templates/data-view";

import { CurrencyContext } from "@/lib/currency";
import { EmptyState } from "@/ui/EmptyState";
import { Text } from "@/ui/Text";
import { FONTS, useCalendarInk, useTheme, useThemedStyles, type ThemeLook } from "@/ui/tokens";

import type { Collection } from "../views/view";
import { useBound, useStateValue, useTree, type BlockProps } from "./bind";
import {
  DaySheet,
  SheetAmount,
  SheetCard,
  SheetQuiet,
  SheetRow,
  SheetTotal,
  useDaySheet,
  type Leave,
} from "./daySheet";
import { fullDate, type Day, type DayItem } from "./days";
import { HiddenBar } from "./hiddenBar";
import { ChevronDownGlyph, ChevronRightGlyph, Sign } from "./icons";
import { PageShownContext, PagerStepContext } from "./pager";
import { UNDER_GRID } from "./payCalendar";

const AFTER_LAYOUT_MS = 60;

/** An item's details, as its card opens to them. */
export function itemDetails(item: DayItem, date: string): [string, string][] {
  if (item.type === "out") {
    const rows: [string, string][] = [
      ["On", `Every ${dayWord(item.day as MonthDay)}`],
      ["From", item.from ? fullDate(item.from) : ""],
      ["Until", item.until ? fullDate(item.until) : "Ongoing"],
    ];
    return item.expected ? [...rows, ["Status", "Expected"]] : rows;
  }
  if (item.expected) {
    const on = (item.day ?? Number((item.natural ?? date).slice(8, 10))) as MonthDay;
    return [
      ["Date", fullDate(date)],
      ["Repeats", `Every ${dayWord(on)}`],
      ["Status", "Expected"],
    ];
  }
  const about = item.about;
  const rows: [string, string][] = [["Date", fullDate(date)]];
  if (about?.repeats !== undefined) rows.push(["Repeats", `Every ${dayWord(about.repeats)}`]);
  if (about?.addedTo) rows.push(["Added to", about.addedTo]);
  if (about) rows.push(["Added by", about.by === "app" ? "The app" : "You"]);
  return rows;
}

type SpentRows = { rows: string; titleField: string; subField?: string; valueField?: string; tap?: unknown };

/** An entry's value in the words its drawer shows it in. */
function cellWords(col: Collection, key: string | undefined, row: BlockRow): string {
  if (!key) return "";
  const field = col.fields.find((f) => f.key === key) as TableField | undefined;
  return field ? shownValue(field, row.data[key]) : String(row.data[key] ?? "");
}

/** The entries of `date` a days read gave. */
export function rowsOn(read: unknown, date: string): BlockRow[] {
  if (!Array.isArray(read)) return [];
  return (read as { day: string; rows: BlockRow[] }[]).find((d) => d.day === date)?.rows ?? [];
}

/** What was spent on a day, one row a thing bought, each opening its entry (`poc.html` `.spent-rows`). */
function BoughtRows({
  spent,
  rows,
  scope,
  all = false,
}: {
  spent: SpentRows;
  rows: BlockRow[];
  scope: BindScope;
  all?: boolean;
}) {
  const themed = useThemedStyles(makeThemed);
  const { col, run } = useTree();
  return (
    <View style={[[styles.bought, themed.bought], all ? styles.boughtAll : null]} testID="day-spent-rows">
      {rows.map((row, i) => {
        const title = cellWords(col, spent.titleField, row);
        const sub = cellWords(col, spent.subField, row);
        const value = cellWords(col, spent.valueField, row);
        return (
          <Pressable
            key={row.id}
            accessibilityRole="button"
            accessibilityLabel={[title, sub, value].filter(Boolean).join(", ")}
            onPress={() => run(spent.tap, { ...scope, item: row })}
            style={({ pressed }) => [
              styles.boughtRow,
              i < rows.length - 1 ? [styles.boughtLine, themed.boughtLine] : null,
              pressed ? themed.pressed : null,
            ]}
            testID={`day-spent-row-${row.id}`}
          >
            <Text style={[styles.boughtTitle, themed.boughtTitle]} numberOfLines={1}>
              {title}
              {sub ? <Text style={[styles.boughtSub, themed.boughtSub]}>{`  ${sub}`}</Text> : null}
            </Text>
            <Text style={[styles.boughtWords, themed.boughtWords]} tabular>
              {value}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** The picked day's heading, "**15th November** expenses": its bold runs set larger (`poc.html` `.cal-dayhead`). */
export function DayHead({ text, scope }: { text: string; scope: BindScope }) {
  const themed = useThemedStyles(makeThemed);
  return (
    <View style={styles.dayHead} accessibilityRole="header" testID="day-head">
      {fillText(text, scope).map((part, i) => (
        <Text key={i} style={part.bold ? [styles.dayDate, themed.dayDate] : [styles.dayWords, themed.dayWords]}>
          {part.text.trim()}
        </Text>
      ))}
    </View>
  );
}

/** The day's commitments as one card (`poc.html` v70 commitCard): a row each, its details under it once tapped, then their total. */
function CommitCard({
  items,
  date,
  open,
  onToggle,
  total,
}: {
  items: { item: DayItem; key: string }[];
  date: string;
  open: string | null;
  onToggle: (key: string) => void;
  total: string;
}) {
  const themed = useThemedStyles(makeThemed);
  const sum = items.reduce((n, { item }) => n + Math.abs(item.amount), 0);
  const currency = useContext(CurrencyContext);
  return (
    <View style={[styles.card, themed.card]} testID="day-commitments">
      <View style={[[styles.bought, themed.bought], styles.boughtAll]}>
        {items.map(({ item, key }, i) => {
          const shown = open === key;
          const amount = formatValue(Math.abs(item.amount), "rmShort", currency);
          const last = i === items.length - 1;
          return (
            <View key={key}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={[item.what, item.expected ? "Expected" : "", amount].filter(Boolean).join(", ")}
                accessibilityState={{ expanded: shown }}
                onPress={() => onToggle(key)}
                style={({ pressed }) => [
                  styles.boughtRow,
                  last && !shown ? null : [styles.boughtLine, themed.boughtLine],
                  pressed ? themed.pressed : null,
                ]}
                testID={`day-item-${item.what}`}
              >
                <Text style={[styles.boughtTitle, themed.boughtTitle]} numberOfLines={1}>
                  {item.what}
                  {item.expected ? <Text style={[styles.boughtSub, themed.boughtSub]}>{"  "}Expected</Text> : null}
                </Text>
                <Text style={[styles.boughtWords, themed.boughtWords]} tabular>
                  {amount}
                </Text>
              </Pressable>
              {shown ? (
                <View
                  style={[styles.rowMore, last ? null : [styles.boughtLine, themed.boughtLine]]}
                  testID={`day-item-${item.what}-more`}
                >
                  {itemDetails(item, date).map(([a, b]) => (
                    <View key={a} style={styles.detail}>
                      <Text style={[styles.rowMoreName, themed.rowMoreName]}>{a}</Text>
                      <Text style={[styles.rowMoreValue, themed.rowMoreValue]} tabular>
                        {b}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
      <View
        style={[styles.total, themed.total]}
        accessible
        accessibilityLabel={`${total}, ${formatValue(sum, "rmShort", currency)}`}
      >
        <Text style={[styles.totalWords, themed.totalWords]}>{total}</Text>
        <View style={styles.amount}>
          <Sign tone="commit" plus={false} size={18} />
          <Text style={[styles.totalWords, themed.totalWords]} tabular testID="day-commitments-total">
            {formatValue(sum, "rmShort", currency)}
          </Text>
        </View>
      </View>
    </View>
  );
}

function ItemCard({
  item,
  date,
  open,
  onToggle,
  shown,
}: {
  item: DayItem;
  date: string;
  open: boolean;
  onToggle: () => void;
  shown: boolean;
}) {
  const themed = useThemedStyles(makeThemed);
  const t = useTheme();
  const out = item.type === "out";
  const currency = useContext(CurrencyContext);
  return (
    <View style={[styles.card, themed.card]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={onToggle}
        style={styles.head}
        testID={`day-item-${item.what}`}
      >
        <Text style={[styles.name, themed.name]} numberOfLines={1}>
          {item.what}
          {out ? <Text style={[styles.small, themed.small]}>{"  "}Commitment</Text> : null}
        </Text>
        <View style={styles.right}>
          <View style={styles.amount}>
            <Sign tone={out ? "commit" : "in"} plus={!out && item.amount > 0} size={18} />
            {out || shown ? (
              <Text style={[styles.words, themed.words]} tabular>
                {formatValue(Math.abs(item.amount), "rmShort", currency)}
              </Text>
            ) : (
              <>
                <Text style={[styles.words, themed.words]}>{currencyOf(currency).symbol}</Text>
                <HiddenBar size="small" />
              </>
            )}
          </View>
          <View style={open ? styles.flipped : null}>
            <ChevronDownGlyph color={t.ink.ink3} />
          </View>
        </View>
      </Pressable>
      {open ? (
        <View style={[styles.more, themed.more]} testID={`day-item-${item.what}-more`}>
          {itemDetails(item, date).map(([a, b]) => (
            <View key={a} style={styles.detail}>
              <Text style={[styles.detailName, themed.detailName]}>{a}</Text>
              <Text style={[styles.detailValue, themed.detailValue]} tabular>
                {b}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function DayCardsBlock({ node }: BlockProps) {
  if (node.in === "sheet") return <DayInSheet node={node} />;
  return <InlineDay node={node} />;
}

/** The day picked, in its sheet while it's open, on the page on show. */
function DayInSheet({ node }: BlockProps) {
  const scope = useBound(node);
  const [pick] = useStateValue(node.pick as string);
  const [open, setOpen] = useDaySheet(node.pick as string);
  const shown = useContext(PageShownContext);
  const days = (resolve(String(node.days), scope) as Day[] | undefined) ?? [];
  const day = shown && open && open === pick ? days.find((d) => d.date === open) : undefined;
  if (!day) return null;
  return (
    <DaySheet
      key={day.date}
      date={day.date}
      todayWord={String(node.today ?? "Today")}
      onClose={() => setOpen(null)}
      testID="exp-day-sheet"
    >
      {(leave) => <SheetDay node={node} day={day} scope={scope} leave={leave} />}
    </DaySheet>
  );
}

/** A money row's amount: shown with its sign, or the currency's symbol ("RM", "S$") and the bar behind the eye. */
function MoneyIn({ amount, shown, total = false }: { amount: number; shown: boolean; total?: boolean }) {
  const currency = useContext(CurrencyContext);
  const minus = amount < 0 ? "−" : "";
  if (shown)
    return <SheetAmount total={total}>{`${minus}${formatValue(Math.abs(amount), "rmShort", currency)}`}</SheetAmount>;
  return (
    <>
      <SheetAmount total={total}>{`${minus}${currencyOf(currency).symbol}`}</SheetAmount>
      <HiddenBar size="small" />
    </>
  );
}

/** An item's details, in place under its row. */
function Details({ item, date, line, testID }: { item: DayItem; date: string; line: boolean; testID: string }) {
  const themed = useThemedStyles(makeThemed);
  return (
    <View style={[styles.sheetMore, line ? [styles.boughtLine, themed.boughtLine] : null]} testID={testID}>
      {itemDetails(item, date).map(([a, b]) => (
        <View key={a} style={styles.detail}>
          <Text style={[styles.detailName, themed.detailName]}>{a}</Text>
          <Text style={[styles.detailValue, themed.detailValue]} tabular>
            {b}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** What's on a day, in its sheet. */
function SheetDay({ node, day, scope, leave }: BlockProps & { day: Day; scope: BindScope; leave: Leave }) {
  const { col, run, addRow } = useTree();
  const ink = useCalendarInk();
  const [shownState] = useStateValue(node.hiddenUnless as string | undefined);
  const shown = !!shownState || !node.hiddenUnless;
  const [open, setOpen] = useState<string | null>(null);
  const keyed = (day.items ?? []).map((item, k) => ({ item, key: `${day.date}:${k}` }));
  const ins = keyed.filter(({ item }) => item.type === "in");
  const outs = keyed.filter(({ item }) => item.type === "out");
  const spent = node.spentRows as SpentRows | undefined;
  const bought = spent ? rowsOn(resolve(spent.rows, scope), day.date) : [];
  const hasCome = day.limit !== null;
  const toggle = (key: string) => setOpen(open === key ? null : key);
  const dateField = col.fields.find((f) => f.type === "date")?.key;
  const addSpend =
    typeof node.add === "string" && addRow && dateField
      ? () => leave(() => addRow(col.key, { [dateField]: day.date }))
      : undefined;
  const itemRows = (list: typeof keyed, amount: (item: DayItem) => ReactNode, said: (item: DayItem) => string) =>
    list.map(({ item, key }, i) => (
      <View key={key}>
        <SheetRow
          title={item.what}
          small={item.expected ? "Expected" : undefined}
          right={amount(item)}
          line={i < list.length - 1 && open !== key}
          onPress={() => toggle(key)}
          label={[item.what, item.expected ? "Expected" : "", said(item)].filter(Boolean).join(", ")}
          expanded={open === key}
          testID={`day-item-${item.what}`}
        />
        {open === key ? (
          <Details item={item} date={day.date} line={i < list.length - 1} testID={`day-item-${item.what}-more`} />
        ) : null}
      </View>
    ));
  const inTotal = ins.reduce((n, { item }) => n + item.amount, 0);
  const outTotal = outs.reduce((n, { item }) => n + Math.abs(item.amount), 0);
  const hidden = (amount: number) => (shown ? formatValue(amount, "rmShort", scope.currency) : "amount hidden");
  const moneyWords = moneyTotalWords(
    ins.map(({ item }) => ({ salary: item.salary === true || item.about?.salary === true })),
    String(node.salaryTotal ?? node.moneyTotal ?? ""),
    String(node.moneyTotal ?? ""),
  );
  const empty = String(node.empty ?? "");
  return (
    <>
      {ins.length ? (
        <SheetCard testID="day-money-in">
          {itemRows(
            ins,
            (item) => (
              <MoneyIn amount={item.amount} shown={shown} />
            ),
            (item) => `${item.amount < 0 ? "minus " : ""}${hidden(Math.abs(item.amount))}`,
          )}
          <SheetTotal
            dot={ink.dots.in}
            words={moneyWords}
            amount={<MoneyIn amount={inTotal} shown={shown} total />}
            label={`${moneyWords}, ${inTotal < 0 ? "minus " : ""}${hidden(Math.abs(inTotal))}`}
            testID="day-money-in-total"
          />
        </SheetCard>
      ) : null}
      {outs.length ? (
        <SheetCard testID="day-commitments">
          {itemRows(
            outs,
            (item) => (
              <SheetAmount>{formatValue(Math.abs(item.amount), "rmShort", scope.currency)}</SheetAmount>
            ),
            (item) => formatValue(Math.abs(item.amount), "rmShort", scope.currency),
          )}
          <SheetTotal
            dot={ink.dots.commit}
            words={String(node.commitTotal ?? "")}
            amount={<SheetAmount total>{formatValue(outTotal, "rmShort", scope.currency)}</SheetAmount>}
            label={`${String(node.commitTotal ?? "")}, ${formatValue(outTotal, "rmShort", scope.currency)}`}
            testID="day-commitments-total"
          />
        </SheetCard>
      ) : null}
      {!hasCome ? (
        keyed.length ? null : (
          <EmptyState title={String(node.nothing ?? "")} place="sheet" testID="day-nothing" />
        )
      ) : day.spent > 0 ? (
        <SheetCard testID="day-spent">
          {bought.map((row, i) => {
            const title = cellWords(col, spent?.titleField, row);
            const sub = cellWords(col, spent?.subField, row);
            const value = cellWords(col, spent?.valueField, row);
            return (
              <SheetRow
                key={row.id}
                title={title}
                small={sub || undefined}
                right={<SheetAmount>{value}</SheetAmount>}
                line={i < bought.length - 1}
                onPress={() => leave(() => run(spent?.tap, { ...scope, item: row }))}
                label={[title, sub, value].filter(Boolean).join(", ")}
                testID={`day-spent-row-${row.id}`}
              />
            );
          })}
          <SheetTotal
            dot={ink.dots.spend}
            words={String(node.total ?? "")}
            amount={<SheetAmount total>{formatValue(day.spent, "rmShort", scope.currency)}</SheetAmount>}
            label={`${String(node.total ?? "")}, ${formatValue(day.spent, "rmShort", scope.currency)}`}
            testID="day-spent-total"
          />
        </SheetCard>
      ) : keyed.length ? (
        <SheetQuiet text={day.when === "today" ? `${empty} yet` : empty} testID="day-nothing" />
      ) : (
        // Board round 75b (calDayBody): a day with nothing on it at all is the empty state; today's adds a spend on it.
        <EmptyState
          title={day.when === "today" ? `${empty} yet` : empty}
          action={day.when === "today" && addSpend ? { label: String(node.add), onPress: addSpend } : undefined}
          place="sheet"
          testID="day-nothing"
        />
      )}
    </>
  );
}

/** Revision 7's and before: the day picked, its cards under the grid. */
function InlineDay({ node }: BlockProps) {
  const scope = useBound(node);
  const [pick] = useStateValue(node.pick as string);
  const days = (resolve(String(node.days), scope) as Day[] | undefined) ?? [];
  const day = days.find((d) => d.date === pick);
  // A date picked again opens with its cards closed (`poc.html` cal-day), so its cards are drawn afresh for each pick.
  return day ? <DayList key={day.date} node={node} day={day} scope={scope} /> : null;
}

function DayList({ node, day, scope }: BlockProps & { day: Day; scope: BindScope }) {
  const themed = useThemedStyles(makeThemed);
  const t = useTheme();
  const { run, showFoot } = useTree();
  const pager = useContext(PagerStepContext);
  const [shown] = useStateValue(node.hiddenUnless as string | undefined);
  const [open, setOpen] = useState<string | null>(null);
  const items = day.items ?? [];
  const hasCome = day.limit !== null;
  const spent = node.spentRows as SpentRows | undefined;
  const bought = spent ? rowsOn(resolve(spent.rows, scope), day.date) : [];
  const spentKey = `${day.date}:spent`;
  const spentOpen = open === spentKey;
  const toggle = (key: string) => {
    if (open === key) {
      setOpen(null);
      return;
    }
    setOpen(key);
    setTimeout(() => showFoot(pager?.growth() ?? 0), AFTER_LAYOUT_MS);
  };
  const empty = String(node.empty ?? "");
  // With `commitTotal`, money in keeps a card each and the commitments come after them in one card of their own.
  const commitTotal = typeof node.commitTotal === "string" ? node.commitTotal : "";
  const keyed = items.map((item, k) => ({ item, key: `${day.date}:${k}` }));
  const outs = commitTotal ? keyed.filter(({ item }) => item.type === "out") : [];
  return (
    <View style={[styles.list, themed.list]} testID={node.id}>
      {node.head ? <DayHead text={String(node.head)} scope={{ ...scope, item: day }} /> : null}
      {keyed
        .filter(({ item }) => !commitTotal || item.type !== "out")
        .map(({ item, key }) => (
          <ItemCard
            key={key}
            item={item}
            date={day.date}
            open={open === key}
            onToggle={() => toggle(key)}
            shown={!!shown || !node.hiddenUnless}
          />
        ))}
      {outs.length ? (
        <CommitCard items={outs} date={day.date} open={open} onToggle={toggle} total={commitTotal} />
      ) : null}
      {hasCome && day.spent > 0 && spent && node.total ? (
        <View style={[styles.card, themed.card]} testID="day-spent">
          <BoughtRows spent={spent} rows={bought} scope={scope} all />
          <View
            style={[styles.total, themed.total]}
            accessible
            accessibilityLabel={`${String(node.total)}, ${formatValue(day.spent, "rmShort", scope.currency)}`}
          >
            <Text style={[styles.totalWords, themed.totalWords]}>{String(node.total)}</Text>
            <View style={styles.amount}>
              <Sign tone="spend" plus={false} size={18} />
              <Text style={[styles.totalWords, themed.totalWords]} tabular testID="day-spent-total">
                {formatValue(day.spent, "rmShort", scope.currency)}
              </Text>
            </View>
          </View>
        </View>
      ) : hasCome && day.spent > 0 ? (
        <View style={[styles.card, themed.card]}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={spent ? { expanded: spentOpen } : undefined}
            onPress={() => (spent ? toggle(spentKey) : run(node.spentTap, { ...scope, item: day }))}
            style={styles.head}
            testID="day-spent"
          >
            <Text style={[styles.words, themed.words]}>{String(node.spentLabel ?? "")}</Text>
            <View style={styles.right}>
              <View style={styles.amount}>
                <Sign tone="spend" plus={false} size={18} />
                <Text style={[styles.words, themed.words]} tabular>
                  {formatValue(day.spent, "rmShort", scope.currency)}
                </Text>
              </View>
              {spent ? (
                <View style={spentOpen ? styles.flipped : null}>
                  <ChevronDownGlyph color={t.ink.ink3} />
                </View>
              ) : (
                <ChevronRightGlyph size={18} color={t.ink.ink3} />
              )}
            </View>
          </Pressable>
          {spent && spentOpen ? <BoughtRows spent={spent} rows={bought} scope={scope} /> : null}
        </View>
      ) : null}
      {hasCome && day.spent <= 0 && empty ? (
        <Text style={[styles.quiet, themed.quiet]} testID="day-nothing">
          {day.when === "today" ? `${empty} yet` : empty}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { ...UNDER_GRID, gap: 6 },
  card: { borderRadius: 12, borderCurve: "continuous" },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    minHeight: 44,
    paddingLeft: 14,
    paddingRight: 10,
  },
  name: { flexShrink: 1, fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 },
  small: { fontFamily: FONTS.regular, fontSize: 14 },
  words: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 },
  right: { flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0 },
  amount: { flexDirection: "row", alignItems: "center", gap: 6 },
  flipped: { transform: [{ rotate: "180deg" }] },
  more: {
    gap: 4,
    marginHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 12,
    borderTopWidth: 1,
  },
  detail: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  detailName: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20 },
  detailValue: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20 },
  quiet: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18 },
  dayHead: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 6,
    paddingTop: 2,
    paddingHorizontal: 2,
    paddingBottom: 4,
  },
  dayDate: { fontFamily: FONTS.semibold, fontSize: 18, lineHeight: 24 },
  dayWords: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18 },
  bought: {
    marginHorizontal: 14,
    paddingTop: 2,
    paddingBottom: 6,
    borderTopWidth: 1,
  },
  // `.spent-all`: listed whole, 4 under the card's top, no rule over them; the total's rule under them.
  boughtAll: { paddingTop: 4, paddingBottom: 0, borderTopWidth: 0 },
  boughtRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 40 },
  // `.cal-total`: 12 above and below, a rule over it, 15/20 semibold.
  total: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    marginHorizontal: 14,
    paddingVertical: 12,
    borderTopWidth: 1,
  },
  totalWords: { fontFamily: FONTS.semibold, fontSize: 15, lineHeight: 20 },
  boughtLine: { borderBottomWidth: 1 },
  // `.spent-rows .sr-more`: a commitment's details under its row, 14/18, the next row's rule under them.
  rowMore: { gap: 4, paddingTop: 2, paddingBottom: 10 },
  rowMoreName: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18 },
  rowMoreValue: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18 },
  boughtTitle: { flexShrink: 1, fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20 },
  boughtSub: { fontFamily: FONTS.regular, fontSize: 13 },
  boughtWords: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20 },
  // A sheet row's details (`.spent-rows .sr-more`, round 63: indented, no line between): 16 in, 2 apart, 12 under,
  // 15/20; the next row's hairline under them.
  sheetMore: { gap: 2, paddingLeft: 16, paddingBottom: 12 },
});

// Colour only, one set per scheme (useThemedStyles).
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    card: { backgroundColor: t.ink.bg },
    name: { color: t.ink.ink },
    small: { color: t.secondaryText },
    words: { color: t.ink.ink },
    more: { borderTopColor: t.ink.line },
    detailName: { color: t.secondaryText },
    detailValue: { color: t.ink.ink },
    quiet: { color: t.secondaryText },
    dayDate: { color: t.ink.ink },
    dayWords: { color: t.secondaryText },
    bought: { borderTopColor: t.ink.line },
    total: { borderTopColor: t.ink.line },
    // UNDER_GRID's rule over what's under the grid.
    list: { borderTopColor: t.ink.line },
    totalWords: { color: t.ink.ink },
    boughtLine: { borderBottomColor: t.ink.line },
    rowMoreName: { color: t.secondaryText },
    rowMoreValue: { color: t.ink.ink },
    pressed: { backgroundColor: t.ink.surface },
    boughtTitle: { color: t.ink.ink },
    boughtSub: { color: t.secondaryText },
    boughtWords: { color: t.ink.ink },
  });
