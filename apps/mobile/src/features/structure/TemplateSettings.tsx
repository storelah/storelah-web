// Settings on a fixed template (`poc.html` settingsView, tdSettingsView): the hub where everything is added and changed.
// "Add" holds a sticker tile for each table she adds to, opening its add drawer over Settings; Expenses' "Your numbers"
// holds the locked numbers (Monthly salary as one wide tile, then Commitments and Planned savings), each opening its own
// change; then About and Delete app. There is no Connections group (board v88 on): Settings › Connected AIs is the one
// place to connect an AI. A save that began on Data's "+" or pencil goes back to that Data table (settings-hub.ts); one
// begun here stays here.
//
// Drawn in both schemes (the dark-mode sweep's worked example): layout in the module's StyleSheet, colour in
// makeThemed (useThemedStyles), so nothing here reads a light-only constant.
import { useRouter } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { currentPm } from "@storelah/shared/money/calendar";
import type { CommandFacts } from "@storelah/shared/money/commands";
import { currencyLine, senWriters } from "@storelah/shared/money/currency";
import { sourceAmount } from "@storelah/shared/money/draft";
import { andList, payMonth } from "@storelah/shared/money/values";
import type { TemplateEngine, TemplateSetup, TemplateSpec } from "@storelah/shared/templates/spec";

import { useDeleteWithUndo } from "@/features/app/delete-app";
import { takeHubReturn } from "@/features/app/settings-hub";
import { useOpenChange, type ChangePick } from "@/features/numbers/open-change";
import { RowDrawer } from "@/features/record/RowDrawer";
import type { AppBundle } from "@/lib/api/queries/apps";
import { useMoneyFacts } from "@/lib/api/queries/money";
import { flattenRows, useCollectionRows } from "@/lib/api/queries/rows";
import { currencyOfApp } from "@/lib/currency";
import { fullDate, isoInAppZone } from "@/renderer/tree/days";
import type { Collection } from "@/renderer/views";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Sticker, type StickerId, type StickerTones } from "@/ui/Sticker";
import { Text } from "@/ui/Text";
import { FONTS, useSchemed, useThemedStyles, type ThemeLook } from "@/ui/tokens";

import { identityHref } from "./IdentityEditor";
import { addTilesOf } from "./settings-tiles";

type Frozen = {
  engine?: TemplateEngine;
  setup?: TemplateSetup;
  change?: TemplateSpec["change"];
};

/** Settings' tiles' names (`poc.html` CHANGE_NAMES). */
const NAMES = {
  monthly: "Monthly salary",
  commits: "Commitments",
  save: "Planned savings",
} as const;

const noop = () => {};

/** Who makes the templates (`poc.html` aboutGroup). */
const AUTHOR = "Storelah";

/** A template with no tones of its own: its stickers take the scheme's. */
const NO_TONES: { light: StickerTones; dark: StickerTones } = { light: {}, dark: {} };

/** One sticker tile (`poc.html` .chg): its sticker, name and value, with a chevron; `wide` lays it out in a row. */
function Tile({
  art,
  title,
  sub,
  wide = false,
  tones,
  onPress,
  testID,
}: {
  art: StickerId;
  title: string;
  /** Its value; null while it loads. */
  sub: string | null;
  wide?: boolean;
  /** The app's ramp, over the scheme's. */
  tones?: StickerTones;
  onPress?: () => void;
  testID: string;
}) {
  const themed = useThemedStyles(makeThemed);
  const words = (
    <>
      <Text style={[styles.tileTitle, themed.ink, wide ? styles.tileTitleWide : null]}>{title}</Text>
      {sub === null ? (
        <Skeleton width={96} height={16} />
      ) : (
        <Text style={[styles.tileSub, themed.ink2]} tabular>
          {sub}
        </Text>
      )}
    </>
  );
  return (
    <PressableScale
      onPress={onPress ?? noop}
      disabled={!onPress}
      feedback="opacity"
      accessibilityRole="button"
      accessibilityLabel={sub ? `${title}, ${sub}` : title}
      style={[styles.tile, themed.surface, wide ? styles.tileWide : styles.tileHalf]}
      testID={testID}
    >
      <View style={[styles.tileGo, wide ? styles.tileGoWide : null]} testID={`${testID}-go`}>
        <Icon name="chevronRight" size={16} tone="ink3" />
      </View>
      <Sticker id={art} tones={tones} testID={`sticker-${art}`} />
      {/* A half tile keeps its art at the top and its words at the foot (round 60 pass 3): any height the row adds
          falls between them. */}
      {wide ? <View style={styles.tileWords}>{words}</View> : <View style={styles.tileFoot}>{words}</View>}
    </PressableScale>
  );
}

function Group({ title, children }: { title?: string; children: ReactNode }) {
  const themed = useThemedStyles(makeThemed);
  return (
    <View style={styles.group}>
      {title ? (
        <Text style={[styles.groupTitle, themed.secondary]} accessibilityRole="header">
          {title}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

function Row({
  label,
  value,
  onPress,
  bad = false,
  last = false,
  testID,
}: {
  label: string;
  /** Its value; null while it loads. */
  value?: string | null;
  onPress?: () => void;
  bad?: boolean;
  last?: boolean;
  testID: string;
}) {
  const themed = useThemedStyles(makeThemed);
  const body = (
    <>
      <Text style={[styles.label, bad ? themed.bad : themed.ink]}>{label}</Text>
      {value !== undefined || onPress ? (
        <View style={styles.right}>
          {value === null ? (
            <Skeleton width={56} height={16} />
          ) : value !== undefined ? (
            <Text style={[styles.words, themed.secondary]} numberOfLines={1}>
              {value}
            </Text>
          ) : null}
          {onPress && !bad ? <Icon name="chevronRight" size={17} tone="ink3" /> : null}
        </View>
      ) : null}
    </>
  );
  const style = [styles.row, last ? null : [styles.line, themed.line]];
  const said = value ? `${label}, ${value}` : label;
  return onPress ? (
    <PressableScale
      onPress={onPress}
      feedback="opacity"
      accessibilityRole="button"
      accessibilityLabel={said}
      style={style}
      testID={testID}
    >
      {body}
    </PressableScale>
  ) : (
    <View style={style} accessible accessibilityLabel={said} testID={testID}>
      {body}
    </View>
  );
}

/** What the Monthly salary tile says (`poc.html` moneyNow): the salary, "Not set", or which have stopped. */
export function salaryLine(facts: CommandFacts): string {
  const active = facts.sources.filter((s) => !s.until);
  if (!active.length) return facts.sources.length ? `${andList(facts.sources.map((s) => s.name))} stopped` : "Not set";
  const main = active.find((s) => s.startsPayMonth) ?? active[0];
  return senWriters(facts.state.currency).whole(sourceAmount(facts, main));
}

/** One table's rows as the phone holds them, in bytes, scaled to all it holds when only its first pages are read. */
function TableSize({ col, onSize }: { col: Collection; onSize: (id: string, bytes: number) => void }) {
  const { data, isPending } = useCollectionRows(col.id);
  useEffect(() => {
    if (isPending) return;
    const rows = flattenRows(data);
    const bytes = JSON.stringify(rows).length;
    const all = col.recordCount ?? rows.length;
    onSize(col.id, rows.length ? Math.round((bytes * Math.max(all, rows.length)) / rows.length) : 0);
  }, [col.id, col.recordCount, data, isPending, onSize]);
  return null;
}

/** "Storage used" (`poc.html` sizeOf): the app's structure and its rows, in KB, or MB from 1,000 KB. */
function useStorageUsed(bundle: AppBundle) {
  const [sizes, setSizes] = useState<Record<string, number>>({});
  const [onSize] = useState(
    () => (id: string, bytes: number) => setSizes((s) => (s[id] === bytes ? s : { ...s, [id]: bytes })),
  );
  const counted = bundle.collections.every((c) => sizes[c.id] !== undefined);
  const bytes =
    JSON.stringify({ app: bundle.app, collections: bundle.collections, components: bundle.components }).length +
    Object.values(sizes).reduce((a, b) => a + b, 0);
  const kb = Math.max(1, Math.round(bytes / 1024));
  const size = !counted ? null : kb < 1000 ? `${kb} KB` : `${(kb / 1024).toFixed(1)} MB`;
  const readers = bundle.collections.map((c) => <TableSize key={c.id} col={c} onSize={onSize} />);
  return { size, readers };
}

export function TemplateSettings({
  bundle,
  canEdit,
  onData,
}: {
  bundle: AppBundle;
  canEdit: boolean;
  /**
   * Unused since the Connections group went (board v88 on). AppPage still passes it; it can go there with its
   * ConnectSheet, which nothing on a template's page opens any more.
   */
  onClaude?: () => void;
  /** Back to Data on `table`, after a save Data's "+" or pencil began. */
  onData?: (table: string) => void;
}) {
  const router = useRouter();
  const { app } = bundle;
  const config = app.config as Frozen | null | undefined;
  const engine = config?.engine;
  const facts = useMoneyFacts(app.slug, { enabled: !!engine }).data ?? null;
  const openChange = useOpenChange(app.slug);
  const remove = useDeleteWithUndo(app);
  const storage = useStorageUsed(bundle);
  // Its template's Add tiles (settings-tiles.ts), each on its table, in the template's tones.
  const addTiles = addTilesOf(app.templateSlug, app.config, bundle.collections);
  const [adding, setAdding] = useState<Collection | null>(null);
  const tones = useSchemed(addTiles.tones ?? NO_TONES);
  const themed = useThemedStyles(makeThemed);
  const add = (col: Collection | undefined) => (canEdit && col ? () => setAdding(col) : undefined);
  const change = (pick: ChangePick) => (canEdit && facts ? () => openChange(pick, config, facts) : undefined);
  const now = facts ? payMonth(facts, currentPm(facts.state, facts.today)) : null;
  // The app's currency, as setup picked it (round 64): read-only here, as the board has no way to change it.
  const currency = currencyOfApp(facts?.state, bundle.collections);
  const say = senWriters(currency);
  const added = (table: string) => {
    const back = takeHubReturn(app.slug);
    if (back) onData?.(table);
  };

  return (
    <View style={styles.view} testID="template-settings">
      {storage.readers}
      {addTiles.tiles.length ? (
        <Group title="Add">
          <View style={styles.grid}>
            {addTiles.tiles.map((t) => (
              <Tile
                key={t.id}
                art={t.art}
                title={t.title ?? t.col.label}
                sub={t.sub}
                tones={tones}
                onPress={add(t.col)}
                testID={`settings-add-${t.id}`}
              />
            ))}
          </View>
        </Group>
      ) : null}
      {engine ? (
        <Group title="Your numbers">
          <View style={styles.grid}>
            <Tile
              art="briefcase"
              title={NAMES.monthly}
              sub={facts ? salaryLine(facts) : null}
              wide
              onPress={change("monthly")}
              testID="settings-monthly"
            />
            <Tile
              art="house"
              title={NAMES.commits}
              sub={now ? `${say.whole(now.commitments)} a month` : null}
              onPress={change("commits")}
              testID="settings-commits"
            />
            <Tile
              art="jar"
              title={NAMES.save}
              sub={now ? `${say.whole(now.keepAmount)} a month` : null}
              onPress={change("save")}
              testID="settings-save"
            />
          </View>
        </Group>
      ) : null}
      <Group title="About">
        <View style={[styles.list, themed.surface]}>
          {canEdit ? (
            <Row
              label="Name"
              value={app.name}
              onPress={() => router.push(identityHref(app.slug))}
              testID="structure-identity"
            />
          ) : null}
          {engine ? <Row label="Currency" value={currencyLine(currency)} testID="settings-currency" /> : null}
          <Row label="Template version" value={String(app.templateRevision ?? 1)} testID="settings-version" />
          <Row label="Author" value={AUTHOR} testID="settings-author" />
          <Row label="Created" value={fullDate(isoInAppZone(app.createdAt).slice(0, 10))} testID="settings-created" />
          <Row label="Storage used" value={storage.size} last testID="settings-storage" />
        </View>
      </Group>
      {canEdit ? (
        <View style={[styles.list, themed.surface]}>
          <Row label="Delete app" bad onPress={() => void remove()} last testID="settings-delete" />
        </View>
      ) : null}
      {adding ? (
        <RowDrawer
          bundle={bundle}
          col={adding}
          target={{ kind: "add" }}
          canEdit={canEdit}
          onClose={() => setAdding(null)}
          onAdded={added}
        />
      ) : null}
    </View>
  );
}

// Layout and type only: the same in both schemes (board round 60 S1 and S7 for the tiles and rows).
const styles = StyleSheet.create({
  view: { gap: 16 },
  group: { gap: 8 },
  groupTitle: { paddingHorizontal: 16, fontFamily: FONTS.regular, fontSize: 14, lineHeight: 18 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  tile: { padding: 16, borderRadius: 20, borderCurve: "continuous" },
  // Two to a row: half the row, less half the 12 between them; at least 132 tall (round 60 S1).
  tileHalf: { flexBasis: "47%", flexGrow: 1, minHeight: 132 },
  tileWide: { width: "100%", flexDirection: "row", alignItems: "center", gap: 16 },
  tileGo: { position: "absolute", top: 16, right: 16 },
  // The wide tile's chevron on its middle (round 60 S1): the tile's own height, centred, 16 in from its right.
  tileGoWide: { top: 0, bottom: 0, justifyContent: "center" },
  tileFoot: { marginTop: "auto" },
  tileWords: { flex: 1, minWidth: 0, paddingRight: 24, gap: 2 },
  tileTitle: { paddingTop: 12, fontFamily: FONTS.semibold, fontSize: 17, lineHeight: 22, letterSpacing: -0.2 },
  tileTitleWide: { paddingTop: 0 },
  tileSub: { marginTop: 2, fontFamily: FONTS.regular, fontSize: 14, lineHeight: 20 },
  list: { borderRadius: 20, borderCurve: "continuous", paddingHorizontal: 16 },
  row: { minHeight: 52, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  line: { borderBottomWidth: 1 },
  label: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 },
  right: { flexShrink: 1, flexDirection: "row", alignItems: "center", gap: 4 },
  words: { flexShrink: 1, fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 },
});

// Colour only, one set per scheme (useThemedStyles): the page's grey for the tiles and lists, its hairline, its inks.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    surface: { backgroundColor: t.ink.surface },
    line: { borderBottomColor: t.ink.line },
    ink: { color: t.ink.ink },
    ink2: { color: t.ink.ink2 },
    secondary: { color: t.secondaryText },
    bad: { color: t.over },
  });
