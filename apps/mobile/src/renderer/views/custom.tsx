// custom (web CustomComponent.tsx): a view designed for one app, stored as data. Its spec names queries and fields and
// never runs code: every value (numbers, query results, a row's fields, arithmetic, conditions, {placeholders}) is
// resolved by the shared interpreter (@storelah/shared/render/custom), and this file only draws the blocks. The same
// card draws a saved view on the Overview (real query results) and a designed view's preview (example results). A block
// kind this build does not know (a newer server's) turns the card into its Problem instead of drawing half a view.
import { Children, useState, type ReactNode } from "react";
import { ScrollView, StyleSheet, useWindowDimensions, View, type LayoutChangeEvent } from "react-native";
import { HugeiconsIcon } from "@hugeicons/react-native";

import { shortNumber, shortValue } from "@storelah/shared/format";
import type { ComponentDataByType, CustomResult } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";
import type {
  CustomBlock,
  CustomConfig,
  CustomFormat,
  CustomIcon,
  CustomItem,
  CustomTone,
  CustomValue,
} from "@storelah/shared/registry/custom";
import {
  barsOf,
  chartOf,
  customCtx,
  customLook,
  fill,
  groups,
  heroFill,
  holds,
  iconFor,
  progressOf,
  resolve,
  rowsOf,
  shortOf,
  type CustomCtx,
  type CustomField,
  type CustomNum,
  type CustomRow,
} from "@storelah/shared/render/custom";
import { seriesColors } from "@storelah/shared/theme/chart";

import { Chip } from "@/ui/Chip";
import { Text, type TextProps } from "@/ui/Text";
import {
  FONTS,
  RADII,
  SPACE,
  TEXT,
  TYPE,
  cardLook,
  toneColor,
  useAppTheme,
  useInk,
  useTheme,
  type Tone,
} from "@/ui/tokens";

import { wellOn } from "../card-ink";
import { CardTitle, Short } from "../CardParts";
import { chartModel, type Fmt } from "../charts/model";
import { ChartEmpty } from "../charts/parts";
import { ColorCard, GlassWell } from "../ColorCard";
import { Ring, Track } from "../Meters";
import { Problem } from "../Problem";
import { VIEW_ICON_SVGS } from "../view-icons";
import { ChartPlot } from "./chart";
import { defineView, type ViewProps } from "./view";

// ---- kinds ---------------------------------------------------------------------------------------------------------

// Keyed by the schema's own unions, so a kind added to registry/custom.ts without a drawing here is a type error.
const ITEM_KINDS: Record<CustomItem["type"], true> = {
  heading: true,
  text: true,
  stat: true,
  progress: true,
  badge: true,
  icon: true,
};
const BLOCK_KINDS: Record<CustomBlock["type"], true> = {
  ...ITEM_KINDS,
  hero: true,
  bars: true,
  chart: true,
  divider: true,
  repeat: true,
};
const knows = (kinds: object, type: unknown) =>
  typeof type === "string" && Object.prototype.hasOwnProperty.call(kinds, type);

/** The first block or repeat item kind this build cannot draw (a newer server's), or null when it draws them all. */
export function unknownKind(config: Pick<CustomConfig, "blocks">): string | null {
  for (const b of config.blocks as { type: unknown; items?: { type: unknown }[] }[]) {
    if (!knows(BLOCK_KINDS, b.type)) return String(b.type);
    if (b.type === "repeat") for (const it of b.items ?? []) if (!knows(ITEM_KINDS, it.type)) return String(it.type);
  }
  return null;
}

/** Repeat cards a row: one on a single column; otherwise two, and the spec's count once the card is 42rem wide. */
export function repeatColumns(columns: number, width: number): number {
  if (columns <= 1) return 1;
  return width >= 672 ? columns : 2;
}

/** Side-by-side tiles (consecutive stats and rings) a row: as many 9rem cells as fit (web auto-fit minmax(9rem,1fr)). */
export function tileColumns(width: number, count: number): number {
  return Math.max(1, Math.min(count, Math.floor((width + TILE_GAP) / (TILE_MIN + TILE_GAP))));
}

const TILE_MIN = 144;
const TILE_GAP = SPACE.md;

// ---- pieces --------------------------------------------------------------------------------------------------------

/** The interpreter's context plus what drawing needs: the palette's series colours, and on a hero its fill (graphs then
 *  sit on a glass well and draw in white tints). */
type Ctx = CustomCtx & { colors?: string[]; well: boolean; fill?: string };

const TONE: Record<CustomTone, Tone> = { neutral: "ink", ok: "ok", warn: "warn", bad: "bad" };

/** The value a stat or hero names (destructured: `.value` reads as a shared value to the lint). */
const specValue = ({ value }: { value: CustomValue }) => value;

/** "piggy_bank" → "piggy bank": what VoiceOver says for an icon that carries meaning. */
const iconLabel = (icon: CustomIcon) => icon.replace(/_/g, " ");

/** An icon in a soft round chip, coloured by tone. `label`: only for an icon that means something on its own. */
function IconChip({
  icon,
  tone = "neutral",
  size = 36,
  label,
}: {
  icon: CustomIcon;
  tone?: CustomTone;
  size?: number;
  label?: string;
}) {
  const ink = useInk();
  const theme = useAppTheme();
  const color = toneColor(TONE[tone], theme, ink);
  const round = { width: size, height: size, borderRadius: size / 2 };
  return (
    <View
      testID={`view-icon-${icon}`}
      style={[styles.iconChip, round]}
      accessible={label != null}
      accessibilityRole={label != null ? "image" : undefined}
      accessibilityLabel={label}
      importantForAccessibility={label != null ? "yes" : "no-hide-descendants"}
      accessibilityElementsHidden={label == null}
    >
      {/* The tone's own colour at 15% under the icon (web bg-ok/15), whatever form the colour card gives it in. */}
      <View
        style={[
          StyleSheet.absoluteFill,
          round,
          tone === "neutral" ? { backgroundColor: ink.surface2 } : { backgroundColor: color, opacity: 0.15 },
        ]}
      />
      <HugeiconsIcon icon={VIEW_ICON_SVGS[icon]} size={Math.round(size * 0.55)} strokeWidth={1.7} color={color} />
    </View>
  );
}

function Eyebrow({ children, ...rest }: { children: string } & Omit<TextProps, "children">) {
  return (
    <Text variant="eyebrow" numberOfLines={1} {...rest}>
      {children}
    </Text>
  );
}

function Numeral({ n, format, ...rest }: { n: CustomNum; format?: CustomFormat } & Omit<TextProps, "children">) {
  return <Short {...shortOf(n, format)} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} {...rest} />;
}

/** Graphs on a hero sit on a glass well, so they stay marked off from the rest of the colour. */
function onWell(ctx: Ctx, graph: ReactNode): ReactNode {
  return <GlassWell on={ctx.well}>{graph}</GlassWell>;
}

/**
 * Equal cells in rows: `columns(width)` a row from the box's own width (measured; the window's until then), the last
 * row padded with empty cells so every cell keeps the same width.
 */
function Grid({ columns, gap, children }: { columns: (width: number) => number; gap: number; children: ReactNode }) {
  const window = useWindowDimensions();
  const [width, setWidth] = useState<number | null>(null);
  const cells = Children.toArray(children);
  const n = Math.max(1, columns(width ?? window.width - 4 * SPACE.md));
  const rows: ReactNode[][] = [];
  for (let i = 0; i < cells.length; i += n) rows.push(cells.slice(i, i + n));
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  return (
    <View onLayout={onLayout} style={{ gap }} testID="custom-grid">
      {rows.map((row, r) => (
        <View key={r} style={[styles.gridRow, { gap }]}>
          {row.map((cell, c) => (
            <View key={c} style={styles.cell}>
              {cell}
            </View>
          ))}
          {Array.from({ length: n - row.length }, (_, k) => (
            <View key={`pad-${k}`} style={styles.cell} />
          ))}
        </View>
      ))}
    </View>
  );
}

// ---- items ---------------------------------------------------------------------------------------------------------

/** One item, at the top level or (with `row`) inside a repeat. `compact`: drawn centred and small in a strip tile. */
function Item({ ctx, b, row, compact = false }: { ctx: Ctx; b: CustomItem; row?: CustomRow; compact?: boolean }) {
  if (compact) {
    switch (b.type) {
      case "heading":
      case "text":
        return (
          <Text tone={b.type === "heading" ? "ink" : "ink2"} style={styles.compactText} numberOfLines={1}>
            {fill(ctx, b.text, row)}
          </Text>
        );
      case "stat":
        return <Numeral n={resolve(ctx, specValue(b), row)} format={b.format} style={styles.compactStat} />;
      case "icon": {
        const { icon, tone } = iconFor(b, row);
        return <IconChip icon={icon} tone={tone} size={40} label={b.cases?.length ? iconLabel(icon) : undefined} />;
      }
      case "badge":
        if (b.when && !holds(ctx, b.when, row)) return null;
        return <Chip tone={b.tone}>{fill(ctx, b.text, row)}</Chip>;
      default:
        break;
    }
  }
  switch (b.type) {
    case "icon": {
      const { icon, tone } = iconFor(b, row);
      return <IconChip icon={icon} tone={tone} label={b.cases?.length ? iconLabel(icon) : undefined} />;
    }
    case "heading":
      return (
        <Text variant="label" accessibilityRole="header">
          {fill(ctx, b.text, row)}
        </Text>
      );
    case "text":
      return (
        <Text tone={b.muted ? "ink3" : "ink2"} style={styles.text}>
          {fill(ctx, b.text, row)}
        </Text>
      );
    case "stat":
      return (
        <View style={styles.stat}>
          {b.icon ? <IconChip icon={b.icon} /> : null}
          <View style={styles.grow}>
            <Eyebrow>{fill(ctx, b.label, row)}</Eyebrow>
            {/* Inside a repeat card a narrower figure, so a half-width card never overflows. */}
            <Numeral
              n={resolve(ctx, specValue(b), row)}
              format={b.format}
              style={row ? styles.statSmall : styles.stat24}
            />
            {b.sub ? (
              <Text variant="caption" tone="ink3" numberOfLines={2}>
                {fill(ctx, b.sub, row)}
              </Text>
            ) : null}
          </View>
        </View>
      );
    case "progress":
      return <Progress ctx={ctx} b={b} row={row} />;
    case "badge":
      if (b.when && !holds(ctx, b.when, row)) return null;
      return <Chip tone={b.tone}>{fill(ctx, b.text, row)}</Chip>;
  }
}

function Progress({ ctx, b, row }: { ctx: Ctx; b: Extract<CustomItem, { type: "progress" }>; row?: CustomRow }) {
  const { value, max, ratio, over, pct } = progressOf(ctx, b, row);
  // "percent" on a progress means how far along it is, not the two amounts as percentages.
  const amount = b.format === "percent" ? { short: pct, full: pct } : shortOf(value, b.format);
  const of = b.format === "percent" ? null : shortOf(max, b.format);
  const spoken = `${b.label}, ${amount.full}${of ? ` of ${of.full}` : ""}${over ? ", over the target" : ""}`;
  if (b.style === "ring") {
    return (
      <View style={styles.ringRow} accessible accessibilityLabel={spoken} testID="custom-ring">
        <View>
          <Ring ratio={ratio} tone={over ? "bad" : "data"} />
          <View style={styles.ringCenter} pointerEvents="none">
            <Text variant="caption" tone="ink" tabular style={styles.medium}>
              {pct}
            </Text>
          </View>
        </View>
        <View style={styles.grow}>
          <Eyebrow>{b.label}</Eyebrow>
          <Text variant="label" tabular numberOfLines={1} style={styles.regular}>
            {amount.short}
            {of ? <Text tone="ink3">{` of ${of.short}`}</Text> : null}
          </Text>
        </View>
      </View>
    );
  }
  return (
    <View style={styles.bar} accessible accessibilityLabel={spoken} testID="custom-bar">
      <View style={styles.between}>
        <Text variant="label" tone="ink2" numberOfLines={1} style={[styles.regular, styles.shrink]}>
          {b.label}
        </Text>
        <Text variant="label" tabular numberOfLines={1} style={styles.regular}>
          {amount.short}
          {of ? <Text tone="ink3">{` / ${of.short}`}</Text> : null}
        </Text>
      </View>
      <Track ratio={ratio} tone={over ? "bad" : "data"} />
    </View>
  );
}

// ---- blocks --------------------------------------------------------------------------------------------------------

function Hero({ ctx, b }: { ctx: Ctx; b: Extract<CustomBlock, { type: "hero" }> }) {
  const aside = ctx.verdict ?? b.aside;
  return (
    <View testID="custom-hero">
      {b.eyebrow || aside ? (
        <View style={styles.between}>
          <Text tone="ink2" numberOfLines={1} style={styles.shrink}>
            {b.eyebrow ? fill(ctx, b.eyebrow) : ""}
          </Text>
          {aside ? (
            <Text numberOfLines={1} style={styles.aside}>
              {fill(ctx, aside)}
            </Text>
          ) : null}
        </View>
      ) : null}
      <View style={styles.heroRow}>
        <Numeral n={resolve(ctx, specValue(b))} format={b.format} style={styles.heroFigure} />
        {b.icon ? <IconChip icon={b.icon} size={52} /> : null}
      </View>
      {b.caption ? (
        <Text variant="label" tone="ink2" style={[styles.regular, styles.caption]}>
          {fill(ctx, b.caption)}
        </Text>
      ) : null}
    </View>
  );
}

function Bars({ ctx, b }: { ctx: Ctx; b: Extract<CustomBlock, { type: "bars" }> }) {
  const { points, field, top } = barsOf(ctx, b);
  return onWell(
    ctx,
    <View style={styles.bars} testID="custom-bars">
      <Eyebrow>{b.title}</Eyebrow>
      {points.length === 0 ? (
        <Text variant="label" tone="ink3" style={styles.regular}>
          No data yet.
        </Text>
      ) : null}
      {points.map(({ label, value: n }, i) => {
        const amount = shortOf({ value: n, field }, b.format);
        return (
          <View key={`${label}-${i}`} style={styles.barRow} accessible accessibilityLabel={`${label}, ${amount.full}`}>
            <View style={styles.between}>
              <Text variant="label" tone="ink2" numberOfLines={1} style={[styles.regular, styles.shrink]}>
                {label}
              </Text>
              <Text variant="label" tabular style={styles.regular}>
                {amount.short}
              </Text>
            </View>
            <Track ratio={top > 0 ? n / top : 0} size="sm" notches={false} />
          </View>
        );
      })}
    </View>,
  );
}

function ChartBlock({ ctx, b }: { ctx: Ctx; b: Extract<CustomBlock, { type: "chart" }> }) {
  const { config, series } = chartOf(ctx, b);
  const colors = seriesColors(ctx.colors, ctx.well);
  const field = config.y.aggregate !== "count" && config.y.field ? ctx.fields.get(config.y.field) : undefined;
  const fmt: Fmt = (n) => (field ? shortValue(n, field) : shortNumber(n));
  const model = chartModel(config, { series }, colors);
  // A pie's gaps are the card's own fill: the hero's colour, or the plain card's in the app's scheme.
  const plain = cardLook(useTheme().ink).fill;
  return onWell(
    ctx,
    <View style={styles.chart} testID="custom-chart">
      <Eyebrow>{b.title}</Eyebrow>
      {model.empty ? (
        <ChartEmpty>No data yet.</ChartEmpty>
      ) : (
        <ChartPlot model={model} colors={colors} fmt={fmt} onColor={ctx.well} gap={ctx.fill ?? plain} field={field} />
      )}
    </View>,
  );
}

function Repeat({ ctx, b }: { ctx: Ctx; b: Extract<CustomBlock, { type: "repeat" }> }) {
  const ink = useInk();
  const rows = rowsOf(ctx, b);
  if (rows.length === 0) {
    return (
      <Text variant="label" tone="ink3" style={styles.regular}>
        {b.empty ?? "Nothing here yet."}
      </Text>
    );
  }
  if (b.layout === "strip") {
    // A row of small tiles that scrolls sideways, like an hourly forecast.
    return (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.stripOuter}
        contentContainerStyle={styles.strip}
        testID="custom-strip"
      >
        {rows.map((row, i) => (
          <View key={i} style={styles.tile} testID={`custom-tile-${i}`}>
            {b.items.map((it, j) => (
              <Item key={j} ctx={ctx} b={it} row={row} compact />
            ))}
          </View>
        ))}
      </ScrollView>
    );
  }
  return (
    <Grid columns={(w) => repeatColumns(b.columns, w)} gap={SPACE.sm + 4}>
      {rows.map((row, i) => (
        <View key={i} style={[styles.repeatCard, { backgroundColor: wellOn(ink) }]} testID={`custom-row-${i}`}>
          {b.items.map((it, j) => (
            <Item key={j} ctx={ctx} b={it} row={row} />
          ))}
        </View>
      ))}
    </Grid>
  );
}

function Block({ ctx, b }: { ctx: Ctx; b: CustomBlock }) {
  switch (b.type) {
    case "hero":
      return <Hero ctx={ctx} b={b} />;
    case "divider":
      return <Divider />;
    case "bars":
      return <Bars ctx={ctx} b={b} />;
    case "chart":
      return <ChartBlock ctx={ctx} b={b} />;
    case "repeat":
      return <Repeat ctx={ctx} b={b} />;
    default:
      return <Item ctx={ctx} b={b} />;
  }
}

function Divider() {
  const ink = useInk();
  return <View testID="custom-divider" style={[styles.divider, { backgroundColor: ink.line }]} />;
}

// ---- the card ------------------------------------------------------------------------------------------------------

/**
 * A designed view as a card: its title, then its blocks, consecutive stats and rings side by side. A hero view is a
 * colour card (the palette's strong tone, or black; the alert's colour while its condition holds).
 */
export function CustomCard({
  title,
  config,
  fields,
  data,
  colors,
  testID,
}: {
  title: string;
  config: CustomConfig;
  fields: CustomField[];
  data: Record<string, CustomResult>;
  colors?: string[];
  testID?: string;
}) {
  const unknown = unknownKind(config);
  if (unknown != null) {
    return (
      <Problem
        testID={testID}
        message={`${title} uses a block this version of the app cannot draw (${unknown}). Update the app to see it.`}
      />
    );
  }
  const base = customCtx(config, data, fields);
  const { hero, color, verdict } = customLook(base);
  const heroColor = hero ? heroFill(color) : undefined;
  const ctx: Ctx = { ...base, colors, verdict, well: hero, fill: heroColor };
  return (
    <ColorCard fill={heroColor} testID={testID} style={styles.card}>
      <CardTitle title={title} />
      <View style={styles.blocks}>
        {groups(config.blocks).map((g, i) =>
          g.length > 1 ? (
            <Grid key={i} columns={(w) => tileColumns(w, g.length)} gap={TILE_GAP}>
              {g.map((b, j) => (
                <Block key={j} ctx={ctx} b={b} />
              ))}
            </Grid>
          ) : (
            <Block key={i} ctx={ctx} b={g[0]} />
          ),
        )}
      </View>
    </ColorCard>
  );
}

function CustomView({ data, ctx }: ViewProps<ConfigOf<"custom">, ComponentDataByType["custom"]>) {
  return (
    <CustomCard
      title={ctx.title}
      config={ctx.config}
      fields={ctx.col.fields}
      data={data}
      colors={ctx.colors}
      testID={`card-${ctx.componentId}`}
    />
  );
}

export const customView = defineView("custom", {
  skeleton: (config) => ({ lines: 4, wide: config.wide }),
  Render: CustomView,
});

const styles = StyleSheet.create({
  card: { gap: SPACE.sm + 4 },
  blocks: { gap: SPACE.md + 4 },
  gridRow: { flexDirection: "row" },
  cell: { flex: 1, minWidth: 0 },
  iconChip: { alignItems: "center", justifyContent: "center", flexShrink: 0 },
  grow: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  regular: { fontFamily: FONTS.regular },
  medium: { fontFamily: FONTS.medium },
  text: { fontFamily: FONTS.regular, fontSize: TYPE.md, lineHeight: 21 },
  stat: { flexDirection: "row", alignItems: "flex-start", gap: SPACE.sm + 4 },
  stat24: { marginTop: SPACE.xs, ...TEXT.figureSm },
  statSmall: { marginTop: SPACE.xs, fontFamily: FONTS.regular, fontSize: 20, lineHeight: 26, letterSpacing: -0.3 },
  compactText: { fontFamily: FONTS.regular, fontSize: TYPE.md, lineHeight: 20, maxWidth: 120, textAlign: "center" },
  compactStat: { fontFamily: FONTS.medium, fontSize: TYPE.lg, lineHeight: 22, letterSpacing: -0.2 },
  ringRow: { flexDirection: "row", alignItems: "center", gap: SPACE.md },
  ringCenter: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  bar: { gap: 10 },
  between: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: SPACE.sm + 4 },
  aside: { flexShrink: 0, maxWidth: "50%" },
  heroRow: { marginTop: SPACE.sm, flexDirection: "row", alignItems: "center", gap: SPACE.md, minWidth: 0 },
  heroFigure: { flexShrink: 1, fontFamily: FONTS.regular, fontSize: 44, lineHeight: 52, letterSpacing: -1.2 },
  caption: { marginTop: SPACE.sm },
  divider: { height: StyleSheet.hairlineWidth },
  bars: { gap: SPACE.sm + 4 },
  barRow: { gap: 6 },
  chart: { gap: SPACE.xs },
  stripOuter: { marginHorizontal: -SPACE.sm },
  strip: { gap: SPACE.xs, paddingHorizontal: SPACE.sm, paddingBottom: SPACE.xs },
  tile: {
    minWidth: 88,
    alignItems: "center",
    gap: 10,
    paddingHorizontal: SPACE.sm,
    paddingVertical: SPACE.xs,
    borderRadius: RADII.md,
    borderCurve: "continuous",
  },
  repeatCard: { gap: SPACE.sm + 4, padding: SPACE.md, borderRadius: RADII.md, borderCurve: "continuous", minWidth: 0 },
});
