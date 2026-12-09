// `keyRows`: a key under a chart. With signs, the calendar's rows (`poc.html` `.cal-sum .r`), whose amounts the eye can
// hide. With tones, Salary breakdown's swatches (`.hkey`). With neither, a sheet's list of figures, each with its note
// under it (`.mrow`), the eye beside the one it hides. Or one row per point of a series, each keeping its shade. A row
// with a `detail` has a dotted label and shows it on tap.
import { useRef } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { formatValue, holds, plainText, resolve, valueOf, type BindScope } from "@storelah/shared/blocks/bind";
import { currencyOf } from "@storelah/shared/money/currency";

import { Text } from "@/ui/Text";
import { FONTS, useCategoryShades, useLookInk, useTheme, useThemedStyles, type ThemeLook } from "@/ui/tokens";

import { useBound, useStateValue, useTree, type BlockProps } from "./bind";
import { EyeButton } from "./hiddenAmount";
import { HiddenBar } from "./hiddenBar";
import { Sign } from "./icons";
import { toneColor, useCardText } from "./look";
import { UNDER_GRID } from "./payCalendar";
import { categoryChoices, shadeFor } from "./shades";
import { useTip } from "./Tip";

type Row = {
  label: string;
  value: unknown;
  format?: string;
  tone?: string;
  sign?: "plus" | "minus";
  detail?: string;
  note?: string;
  hiddenUnless?: string;
  eye?: boolean;
  if?: unknown;
};

/** The figure in a swatch key: its number alone, without its currency, because the swatch has said what it is. */
export function keyFigure(value: unknown, format?: string, currency?: string | null): string {
  const written = formatValue(value, format, currency);
  const { prefix } = currencyOf(currency);
  return written.startsWith(prefix) ? written.slice(prefix.length) : written;
}

function Label({ row, scope }: { row: Row; scope: BindScope }) {
  const showTip = useTip();
  const ref = useRef<View>(null);
  const themed = useThemedStyles(makeThemed);
  const card = useCardText();
  const detail = row.detail ? plainText(row.detail, scope) : "";
  const name = detail ? (
    <Pressable ref={ref} collapsable={false} accessibilityHint={detail} onPress={() => showTip(detail, ref.current)}>
      <Text style={[styles.words, themed.words, card.dotted]}>{row.label}</Text>
    </Pressable>
  ) : (
    <Text style={[styles.words, themed.words]}>{row.label}</Text>
  );
  if (!row.note) return name;
  return (
    <View>
      {name}
      <Text style={[styles.note, themed.note]}>{plainText(row.note, scope)}</Text>
    </View>
  );
}

/** A figure in a sheet's list, with its note under its name, and behind the eye when it has one. */
function ListRow({ row, scope }: { row: Row; scope: BindScope }) {
  const [shown, setShown] = useStateValue(row.hiddenUnless);
  const { value: written } = row;
  const hidden = !!row.hiddenUnless && !shown;
  const themed = useThemedStyles(makeThemed);
  return (
    <View style={[styles.listRow, themed.listRow]} testID={`key-${row.label}`}>
      <View style={styles.listName}>
        <Text style={[styles.listLabel, themed.words]}>{row.label}</Text>
        {row.note ? <Text style={[styles.note, themed.note]}>{plainText(row.note, scope)}</Text> : null}
      </View>
      <View style={styles.listValue}>
        {hidden ? (
          <>
            <Text style={[styles.listFigure, themed.words]}>{currencyOf(scope.currency).symbol}</Text>
            <HiddenBar size="small" />
          </>
        ) : (
          <Text style={[styles.listFigure, themed.words]} tabular>
            {formatValue(valueOf(written, scope), row.format, scope.currency)}
          </Text>
        )}
        {row.eye && row.hiddenUnless ? (
          <EyeButton shown={!!shown} onPress={() => setShown(!shown)} style={styles.listEye} testID="key-eye" />
        ) : null}
      </View>
    </View>
  );
}

function SignedRow({ row, scope }: { row: Row; scope: BindScope }) {
  const [shown] = useStateValue(row.hiddenUnless);
  const { value: written } = row;
  const raw = valueOf(written, scope);
  const amount = typeof raw === "number" ? raw : 0;
  const hidden = !!row.hiddenUnless && !shown;
  const themed = useThemedStyles(makeThemed);
  return (
    <View style={styles.signed} testID={`key-${row.label}`}>
      <Label row={row} scope={scope} />
      <View style={styles.amount}>
        {amount ? <Sign tone={row.tone} plus={row.sign === "plus"} size={18} /> : null}
        {hidden ? (
          <>
            <Text style={[styles.words, themed.words]}>{currencyOf(scope.currency).symbol}</Text>
            <HiddenBar size="small" />
          </>
        ) : (
          <Text style={[styles.words, themed.words]} tabular>
            {formatValue(Math.abs(amount), row.format, scope.currency)}
          </Text>
        )}
      </View>
    </View>
  );
}

/** One swatch row, shared with the ring's key. */
export function SwatchRow({
  color,
  label,
  figure,
  bad,
}: {
  color: string;
  label: React.ReactNode;
  figure: string;
  bad?: boolean;
}) {
  const themed = useThemedStyles(makeThemed);
  return (
    <View style={styles.swatchRow}>
      <View style={[styles.swatch, { backgroundColor: color }]} />
      <View style={styles.swatchLabel}>{label}</View>
      <Text style={[styles.words, bad ? themed.bad : themed.words]} tabular>
        {figure}
      </Text>
    </View>
  );
}

function SwatchKeyRow({ row, scope }: { row: Row; scope: BindScope }) {
  const { value: written } = row;
  const raw = valueOf(written, scope);
  const look = useLookInk();
  const t = useTheme();
  return (
    <SwatchRow
      color={toneColor(row.tone, look, t)}
      label={<Label row={row} scope={scope} />}
      figure={keyFigure(raw, row.format, scope.currency)}
      bad={typeof raw === "number" && raw < 0}
    />
  );
}

function SeriesKey({ node, scope }: BlockProps & { scope: BindScope }) {
  const { col, config } = useTree();
  const shades = useCategoryShades();
  const t = useTheme();
  const themed = useThemedStyles(makeThemed);
  const points = resolve(String(node.items), scope);
  if (!Array.isArray(points) || points.length === 0) return null;
  const choices = categoryChoices(col, config, String(node.items));
  return (
    <View style={styles.swatches} testID={node.id}>
      {(points as { label: string; value: number }[]).map(({ label, value: amount }) => (
        <SwatchRow
          key={label}
          color={shadeFor(label, choices, shades, t.ink.ink3)}
          label={<Text style={[styles.words, themed.words]}>{label}</Text>}
          figure={keyFigure(amount, (node.format as string) ?? "rmShort", scope.currency)}
        />
      ))}
    </View>
  );
}

export function KeyRowsBlock({ node }: BlockProps) {
  const scope = useBound(node);
  const themeLine = useTheme().ink.line;
  if (node.if !== undefined && !holds(node.if, scope)) return null;
  if (node.items) return <SeriesKey node={node} scope={scope} />;
  const rows = ((node.rows ?? []) as Row[]).filter((r) => r.if === undefined || holds(r.if, scope));
  if (rows.length === 0) return null;
  if (rows.some((r) => r.sign)) {
    return (
      <View style={[styles.signedRows, { borderTopColor: themeLine }]} testID={node.id}>
        {rows.map((r) => (
          <SignedRow key={r.label} row={r} scope={scope} />
        ))}
      </View>
    );
  }
  if (rows.some((r) => r.tone)) {
    return (
      <View style={styles.swatches} testID={node.id}>
        {rows.map((r) => (
          <SwatchKeyRow key={r.label} row={r} scope={scope} />
        ))}
      </View>
    );
  }
  return (
    <View testID={node.id}>
      {rows.map((r) => (
        <ListRow key={r.label} row={r} scope={scope} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  words: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 },
  signedRows: { ...UNDER_GRID, gap: 6 },
  signed: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 },
  amount: { flexDirection: "row", alignItems: "center", gap: 6 },
  swatches: { gap: 6, marginTop: 12 },
  swatchRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  swatch: { width: 12, height: 12, borderRadius: 3 },
  swatchLabel: { flex: 1, minWidth: 0, alignItems: "flex-start" },
  // `.mrow`.
  listRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  listName: { flexShrink: 1, gap: 2 },
  listLabel: { fontFamily: FONTS.medium, fontSize: 17, lineHeight: 22 },
  note: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18 },
  listValue: { flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0 },
  listFigure: { fontFamily: FONTS.semibold, fontSize: 18, lineHeight: 24 },
  listEye: { width: 32, height: 32, marginRight: -6 },
});

// Colour only, one set per scheme (useThemedStyles): the rows' ink, a figure over its limit, the notes' grey and the
// list's hairline.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    words: { color: t.ink.ink },
    bad: { color: t.over },
    note: { color: t.secondaryText },
    listRow: { borderBottomColor: t.ink.line },
  });
