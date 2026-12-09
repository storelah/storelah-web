// `breakdown`: Salary breakdown's "Bar and tree" (board v103 bkBar, bkTree; rounds 75b to 77, the founder's pick B2).
// One 12 pt bar of the rows shown, in order, 1 pt apart; savings eaten by spending show as a dashed outline. Each part
// says its name and figure on tap. Under it, the rows as a tree: an 8 pt dot in the row's colour, its name, its figure in
// tabular figures; a row with children opens in place onto them, 14/20 in the secondary ink under a 1.5 pt "L" from the
// dot. A row's note sits under it ("Plan was RM 254").
//
// Revision 11 (board v110 bkParts, bkBar; rounds 81b and 82): Commitments (each by name), To spend and To save. To spend
// is its `parts` added up, one part of the bar in its colour, closed at first; open, it shows Already spent and Remaining
// free to spend, each with a square swatch in its colour, and its part of the bar splits into them: Already spent in
// BREAKDOWN's `used` blue, Remaining in To spend's own. Spent is one colour.
// Revision 10's rows still draw (an app not yet upgraded): Spent in its categories' shades (the four largest and Other),
// open on them, and what is still free to spend as Spent's colour at 22% with a 1.5 pt edge of it (a ring for its dot).
import { useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { formatValue, holds, plainText, resolve, valueOf } from "@storelah/shared/blocks/bind";
import { NONE_BUCKET } from "@storelah/shared/records/shape";
import { mixHex } from "@storelah/shared/theme/chart";

import { Text } from "@/ui/Text";
import {
  BREAKDOWN,
  FONTS,
  type BreakdownInk,
  useCategoryShades,
  useLookInk,
  useSchemed,
  useTheme,
  useThemedStyles,
  type LookInk,
  type ThemeLook,
} from "@/ui/tokens";

import { useBound, useTree, type BlockProps } from "./bind";
import type { Day } from "./days";
import { ChevronDownGlyph } from "./icons";
import { keyFigure } from "./keyRows";
import { toneColor } from "./look";
import { categoryChoices, shadeFor } from "./shades";
import { useTip } from "./Tip";

/** One of a row's parts (revision 11): To spend's Already spent and Remaining free to spend. */
type RowPart = { label: string; value: unknown; tone: string };

type Row = {
  label: string;
  value: unknown;
  format?: string;
  tone: string;
  hollow?: boolean;
  kids?: "commitments" | "categories";
  open?: boolean;
  of?: unknown;
  gone?: string;
  overIf?: unknown;
  abs?: boolean;
  note?: string;
  bar?: boolean;
  parts?: RowPart[];
  if?: unknown;
};

/** The tree's colours, from the theme (light and dark). */
const makeTreeLook = (t: ThemeLook) => ({
  ground: t.ink.bg,
  ink: { color: t.ink.ink },
  bad: { color: t.over },
  quiet: t.secondaryText,
  note: { color: t.secondaryText },
  kid: { color: t.ink.ink2 },
  line: { borderColor: t.ink.lineStrong },
});

/** A child row: a commitment by name, a category or one of a row's parts, with a swatch in its colour when it has one. */
export type Part = { label: string; amount: number; swatch?: string };

/** The bar's and the tree's sizes (`#display .bk-bar`, `.bk-r`, `.bk-c li`, `.bk-sub`). */
const SIZE = { bar: 12, row: 44, kid: 28, kidIn: 21, dot: 8, swatch: 8, line: 1.5 } as const;
/** What is still free to spend: Spent's colour at 22% on the page (`--bk-free`). */
const FREE_KEEP = 0.22;

/**
 * What was spent on, largest first: the `top` largest categories, then the rest, with spending of no category, as
 * `other` (board bkModel). A category with nothing spent is left out.
 */
export function topCategories(points: readonly { label: string; value: number }[], top: number, other: string): Part[] {
  const merged = new Map<string, number>();
  for (const { label, value } of points) {
    const name = label === NONE_BUCKET ? other : label;
    merged.set(name, (merged.get(name) ?? 0) + (Number(value) || 0));
  }
  const ranked = [...merged].map(([label, amount]) => ({ label, amount })).filter((p) => p.amount > 0);
  ranked.sort((a, b) => b.amount - a.amount);
  const named = ranked.filter((p) => p.label !== other).slice(0, top);
  const rest = ranked.filter((p) => !named.includes(p)).reduce((sum, p) => sum + p.amount, 0);
  return rest > 0 ? [...named, { label: other, amount: rest }] : named;
}

/** The pay month's commitments by name, largest first, from its days' `out` items. */
export function commitmentsOf(days: readonly Day[]): Part[] {
  const by = new Map<string, number>();
  for (const day of days)
    for (const item of day.items ?? [])
      if (item.type === "out") by.set(item.what, (by.get(item.what) ?? 0) + Math.abs(item.amount));
  return [...by].map(([label, amount]) => ({ label, amount })).sort((a, b) => b.amount - a.amount);
}

/**
 * A row's colour: Salary breakdown's own for commitments, savings and what is already spent (`--bk-used`), the chart's
 * for spending (`--cal-spend: var(--b2)`, the app's scale in the scheme drawn).
 */
function toneOf(tone: string, look: LookInk, own: BreakdownInk, t: ThemeLook): string {
  if (tone === "commit") return own.commit;
  if (tone === "kept") return own.kept;
  if (tone === "used") return own.used;
  if (tone === "spend") return look.scale[1];
  return toneColor(tone, look, t);
}

/**
 * A category's or a commitment's row (`.bk-c li`, and Spending breakdown's list): a swatch or none, its name, its figure,
 * which `quiet` puts in the quiet ink (Spending breakdown with nothing spent, `.spent.none .hkey .a`).
 */
export function CategoryRow({
  label,
  figure,
  swatch,
  quiet,
  testID,
}: {
  label: string;
  figure: string;
  swatch?: string;
  quiet?: boolean;
  testID?: string;
}) {
  const look = useThemedStyles(makeTreeLook);
  return (
    <View style={styles.kidRow} testID={testID}>
      {swatch ? <View style={[styles.swatch, { backgroundColor: swatch }]} /> : null}
      <Text style={[styles.kidName, look.kid]} numberOfLines={1}>
        {label}
      </Text>
      <Text style={[styles.kidFigure, quiet ? { color: look.quiet } : look.kid]} tabular>
        {figure}
      </Text>
    </View>
  );
}

/** The "L" from the parent's dot to a child row, and on to the next (`.bk-c li::before`, `::after`). */
function Connector({ first, last }: { first: boolean; last: boolean }) {
  const look = useThemedStyles(makeTreeLook);
  return (
    <>
      <View pointerEvents="none" style={[styles.elbow, look.line, first ? styles.elbowFirst : null]} />
      {last ? null : <View pointerEvents="none" style={[styles.onward, look.line]} />}
    </>
  );
}

type Shown = { row: Row; value: number; figure: string; bad: boolean; color: string; kids: Part[] };

export function BreakdownBlock({ node }: BlockProps) {
  const scope = useBound(node);
  const look = useLookInk();
  const shades = useCategoryShades();
  const theme = useTheme();
  const own = useSchemed(BREAKDOWN);
  const tree = useThemedStyles(makeTreeLook);
  const { col, config } = useTree();
  const showTip = useTip();
  const bar = useRef<View>(null);
  const width = useRef(0);
  const other = typeof node.other === "string" ? node.other : "Other";
  const cats =
    typeof node.cats === "string"
      ? topCategories(
          (resolve(node.cats, scope) as { label: string; value: number }[] | undefined) ?? [],
          Number(node.top ?? 4),
          other,
        )
      : [];
  const days = typeof node.days === "string" ? ((resolve(node.days, scope) as Day[] | undefined) ?? []) : [];
  const choices = typeof node.cats === "string" ? categoryChoices(col, config, node.cats) : [];
  // The categories in Spending breakdown's shades (round 97: each its own, by its value), so the bar and the ring agree.
  const shade = (label: string) => shadeFor(label, choices, shades, theme.ink.ink3);
  const rows = ((node.rows ?? []) as Row[]).filter((r) => r.if === undefined || holds(r.if, scope));
  const numberOf = (written: unknown) => {
    const raw = valueOf(written, scope);
    return typeof raw === "number" ? raw : 0;
  };
  const shown: Shown[] = rows.map((row) => {
    const { value: written } = row;
    const parts = row.parts?.map(({ label, value: part, tone }) => ({
      label,
      amount: numberOf(part),
      swatch: toneOf(tone, look, own, theme),
    }));
    const number = parts ? parts.reduce((sum, p) => sum + p.amount, 0) : numberOf(written);
    const value = row.abs ? Math.abs(number) : number;
    const bad = row.overIf !== undefined && holds(row.overIf, scope);
    const of = row.of === undefined ? null : valueOf(row.of, scope);
    const format = row.format ?? "rmShort";
    const figure =
      bad && typeof of === "number"
        ? `${formatValue(value, format, scope.currency)} of ${keyFigure(of, format, scope.currency)}`
        : formatValue(value, format, scope.currency);
    const kids =
      parts ??
      (row.kids === "categories"
        ? cats.map((c) => ({ ...c, swatch: shade(c.label) }))
        : row.kids === "commitments"
          ? commitmentsOf(days)
          : []);
    return { row, value, figure, bad, color: toneOf(row.tone, look, own, theme), kids };
  });
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(rows.filter((r) => r.open).map((r) => r.label)));
  const toggle = (label: string) => {
    const next = new Set(open);
    if (next.has(label)) next.delete(label);
    else next.add(label);
    setOpen(next);
  };

  // The bar's parts, in the rows' order, each with what its tap says: a row split into its categories, or into its parts
  // while it's open.
  type Segment = { key: string; amount: number; color: string; tip: string; hollow?: boolean; gone?: boolean };
  const segments: Segment[] = shown.flatMap(({ row, value, color, bad, kids }): Segment[] => {
    if (row.bar === false) return [];
    const money = (v: number) => formatValue(v, "rmShort", scope.currency);
    const split = row.kids === "categories" || (!!row.parts && open.has(row.label));
    const parts: Segment[] =
      split && kids.length
        ? kids.map((k) => ({
            key: `${row.label}:${k.label}`,
            amount: k.amount,
            color: k.swatch ?? color,
            tip: `${k.label}\n${money(k.amount)}`,
          }))
        : [{ key: row.label, amount: value, color, tip: `${row.label}\n${money(value)}`, hollow: row.hollow }];
    const of = row.of === undefined ? null : valueOf(row.of, scope);
    if (bad && typeof of === "number" && of > value)
      parts.push({
        key: `${row.label}:gone`,
        amount: of - value,
        color,
        tip: `${row.gone ?? row.label}\n${money(of - value)}`,
        gone: true,
      });
    return parts.filter((p) => p.amount > 0);
  });
  const total = segments.reduce((sum, s) => sum + s.amount, 0);
  const said = shown.map((s) => `${s.row.label} ${s.figure}`).join(", ");

  const onBar = (x: number) => {
    if (!width.current || !total) return;
    let at = 0;
    for (const s of segments) {
      const w = (s.amount / total) * width.current;
      if (x <= at + w) return showTip(s.tip, bar.current, { x: at, width: w });
      at += w;
    }
  };

  return (
    <View style={styles.box} testID={node.id}>
      {segments.length ? (
        <Pressable
          ref={bar}
          collapsable={false}
          onPress={(e) => onBar(e.nativeEvent.locationX)}
          onLayout={(e) => {
            width.current = e.nativeEvent.layout.width;
          }}
          accessible
          accessibilityRole="image"
          accessibilityLabel={said}
          style={styles.bar}
          testID={`${node.id}-bar`}
        >
          {segments.map((s, i) => (
            <View
              key={s.key}
              style={[
                styles.part,
                { flexGrow: s.amount },
                s.gone
                  ? [styles.gone, { borderColor: s.color }, i === segments.length - 1 ? styles.goneEnd : null]
                  : s.hollow
                    ? {
                        backgroundColor: mixHex(s.color, tree.ground, FREE_KEEP),
                        borderWidth: SIZE.line,
                        borderColor: s.color,
                      }
                    : { backgroundColor: s.color },
              ]}
              testID={`${node.id}-part-${s.key}`}
            />
          ))}
        </Pressable>
      ) : null}
      {shown.map(({ row, figure, bad, color, kids }) => {
        const opens = kids.length > 0;
        const on = opens && open.has(row.label);
        const head = (
          <>
            <View
              style={[styles.dot, row.hollow ? { borderWidth: 2, borderColor: color } : { backgroundColor: color }]}
            />
            <Text style={[styles.name, tree.ink]} numberOfLines={1}>
              {row.label}
            </Text>
            <Text style={[styles.figure, bad ? tree.bad : tree.ink]} tabular testID={`${node.id}-${row.label}-figure`}>
              {figure}
            </Text>
          </>
        );
        return (
          <View key={row.label} testID={`${node.id}-${row.label}`}>
            {opens ? (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: on }}
                accessibilityLabel={`${row.label}, ${figure}`}
                onPress={() => toggle(row.label)}
                style={styles.row}
                testID={`${node.id}-${row.label}-toggle`}
              >
                {head}
                <View style={[styles.chevron, on ? styles.chevronOpen : null]}>
                  <ChevronDownGlyph size={16} color={tree.quiet} />
                </View>
              </Pressable>
            ) : (
              <View style={styles.row} accessible accessibilityLabel={`${row.label}, ${figure}`}>
                {head}
              </View>
            )}
            {row.note ? <Text style={[styles.note, tree.note]}>{plainText(row.note, scope)}</Text> : null}
            {on ? (
              <View style={styles.kids} testID={`${node.id}-${row.label}-kids`}>
                {kids.map((k, i) => (
                  <View key={k.label} style={styles.kid}>
                    <Connector first={i === 0} last={i === kids.length - 1} />
                    <CategoryRow
                      label={k.label}
                      figure={formatValue(k.amount, "rmShort", scope.currency)}
                      swatch={k.swatch}
                    />
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginTop: 12 },
  // `.bk-bar`: 12 high, round 6 as a whole, 1 apart, each part at least 2 wide, 6 over the tree.
  bar: {
    flexDirection: "row",
    gap: 1,
    height: SIZE.bar,
    marginBottom: 6,
    borderRadius: SIZE.bar / 2,
    overflow: "hidden",
  },
  part: { flexBasis: 0, minWidth: 2 },
  gone: { borderWidth: SIZE.line, borderStyle: "dashed" },
  goneEnd: { borderTopRightRadius: SIZE.bar / 2, borderBottomRightRadius: SIZE.bar / 2 },
  // `.bk-r`: 44 high, 10 apart, 400 16/22 ink, the figure tabular.
  row: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: SIZE.row },
  dot: { width: SIZE.dot, height: SIZE.dot, borderRadius: SIZE.dot / 2 },
  name: { flex: 1, minWidth: 0, fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 },
  figure: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 },
  chevron: { width: 16, alignItems: "center" },
  chevronOpen: { transform: [{ rotate: "180deg" }] },
  // `.bk-sub`: 10 up into the row, 18 in, 14/20 in the quiet grey.
  note: {
    marginTop: -10,
    marginBottom: 4,
    marginLeft: 18,
    fontFamily: FONTS.regular,
    fontSize: 14,
    lineHeight: 20,
  },
  // `.bk-c`: 6 up into the row, 3 in, 6 under.
  kids: { marginTop: -6, marginBottom: 6, marginLeft: 3 },
  kidRow: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: SIZE.kid },
  kid: { paddingLeft: SIZE.kidIn },
  kidName: { flex: 1, minWidth: 0, fontFamily: FONTS.regular, fontSize: 14, lineHeight: 20 },
  kidFigure: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 20 },
  swatch: { width: SIZE.swatch, height: SIZE.swatch, borderRadius: 2 },
  elbow: {
    position: "absolute",
    left: 0,
    top: 0,
    width: 9,
    height: "50%",
    borderLeftWidth: SIZE.line,
    borderBottomWidth: SIZE.line,
    borderBottomLeftRadius: 4,
  },
  elbowFirst: { top: -8, height: SIZE.kid / 2 + 8 },
  onward: { position: "absolute", left: 0, top: "50%", bottom: 0, borderLeftWidth: SIZE.line },
});
