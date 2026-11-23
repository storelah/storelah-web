// Settings on a fixed template (`poc.html` settingsView, tdSettingsView): the hub where everything is added and changed.
// "Add" holds a sticker tile for each table she adds to, opening its add drawer over Settings; Expenses' "Your numbers"
// holds the locked numbers (Monthly salary as one wide tile, then Commitments and Planned savings), each opening its own
// change; then Connections (Claude), About, and Delete app. A save that began on Data's "+" or pencil goes back to that
// Data table (settings-hub.ts); one begun here stays here.
import { useRouter } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { currentPm } from "@storelah/shared/money/calendar";
import type { CommandFacts } from "@storelah/shared/money/commands";
import { sourceAmount } from "@storelah/shared/money/draft";
import { andList, payMonth, rm } from "@storelah/shared/money/values";
import { STICKER_TONES } from "@storelah/shared/brand/stickers";
import { listsOf } from "@storelah/shared/templates/data-view";
import type { TemplateEngine, TemplateSetup, TemplateSpec } from "@storelah/shared/templates/spec";

import { useClaudeConnected } from "@/features/app/ConnectSheet";
import { useDeleteWithUndo } from "@/features/app/delete-app";
import { takeHubReturn } from "@/features/app/settings-hub";
import { useOpenChange, type ChangePick } from "@/features/numbers/open-change";
import { RowDrawer } from "@/features/record/RowDrawer";
import type { AppBundle } from "@/lib/api/queries/apps";
import { useMoneyFacts } from "@/lib/api/queries/money";
import { flattenRows, useCollectionRows } from "@/lib/api/queries/rows";
import { fullDate, isoInAppZone } from "@/renderer/tree/days";
import type { Collection } from "@/renderer/views";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Sticker, type StickerId, type StickerTones } from "@/ui/Sticker";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, SECONDARY_TEXT, useSchemed } from "@/ui/tokens";

import { identityHref } from "./IdentityEditor";

type Frozen = {
  engine?: TemplateEngine;
  setup?: TemplateSetup;
  change?: TemplateSpec["change"];
};

/** Settings' tiles' names (`poc.html` CHANGE_NAMES). */
const NAMES = {
  spend: "Spending",
  once: "Additional income",
  monthly: "Monthly salary",
  commits: "Commitments",
  save: "Planned savings",
} as const;

const noop = () => {};

/** Who makes the templates (`poc.html` aboutGroup). */
const AUTHOR = "Storelah";

/** To-do's tiles take To-do's own ramp (`poc.html` .chg.todo); in the dark its lightest and darkest swap. */
const TODO_TONES: { light: StickerTones; dark: StickerTones } = STICKER_TONES.todo;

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
  const words = (
    <>
      <Text style={[styles.tileTitle, wide ? styles.tileTitleWide : null]}>{title}</Text>
      {sub === null ? (
        <Skeleton width={96} height={16} />
      ) : (
        <Text style={styles.tileSub} tabular>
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
      style={[styles.tile, wide ? styles.tileWide : styles.tileHalf]}
      testID={testID}
    >
      <View style={styles.tileGo}>
        <Icon name="chevronRight" size={16} tone="ink3" />
      </View>
      <Sticker id={art} tones={tones} testID={`sticker-${art}`} />
      {wide ? <View style={styles.tileWords}>{words}</View> : words}
    </PressableScale>
  );
}

function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <View style={styles.group}>
      {title ? (
        <Text style={styles.groupTitle} accessibilityRole="header">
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
  const body = (
    <>
      <Text style={[styles.label, bad ? styles.bad : null]}>{label}</Text>
      {value !== undefined || onPress ? (
        <View style={styles.right}>
          {value === null ? (
            <Skeleton width={56} height={16} />
          ) : value !== undefined ? (
            <Text style={styles.words} numberOfLines={1}>
              {value}
            </Text>
          ) : null}
          {onPress && !bad ? <Icon name="chevronRight" size={17} tone="ink3" /> : null}
        </View>
      ) : null}
    </>
  );
  const style = [styles.row, last ? null : styles.line];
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
  return `RM ${rm(sourceAmount(facts, main))}`;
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
  onClaude,
  onData,
}: {
  bundle: AppBundle;
  canEdit: boolean;
  /** Connections' Claude: the same sheet as the bar's Claude button. */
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
  // To-do's lists, in their order.
  const lists = listsOf(app.config).flatMap((key) => bundle.collections.filter((c) => c.key === key));
  const claude = useClaudeConnected(true);
  const [adding, setAdding] = useState<Collection | null>(null);
  const todoTones = useSchemed(TODO_TONES);
  const colOf = (key: string | undefined) => bundle.collections.find((c) => c.key === key);
  const add = (col: Collection | undefined) => (canEdit && col ? () => setAdding(col) : undefined);
  const change = (pick: ChangePick) => (canEdit && facts ? () => openChange(pick, config, facts) : undefined);
  const now = facts ? payMonth(facts, currentPm(facts.state, facts.today)) : null;
  const added = (table: string) => {
    const back = takeHubReturn(app.slug);
    if (back) onData?.(table);
  };

  return (
    <View style={styles.view} testID="template-settings">
      {storage.readers}
      <Group title="Add">
        <View style={styles.grid}>
          {engine ? (
            <>
              <Tile
                art="bags"
                title={NAMES.spend}
                sub="Food and transport"
                onPress={add(colOf(engine.tables.spending))}
                testID="settings-add-spend"
              />
              <Tile
                art="gift"
                title={NAMES.once}
                sub="A bonus or side job"
                onPress={add(colOf(engine.tables.moneyIn))}
                testID="settings-add-once"
              />
            </>
          ) : (
            lists.map((c, i) => (
              <Tile
                key={c.key}
                art={i === 0 ? "laptop" : "plant"}
                title={c.label}
                sub={i === 0 ? "Meetings and tasks" : "Errands and plans"}
                tones={todoTones}
                onPress={add(c)}
                testID={`settings-add-${c.key}`}
              />
            ))
          )}
        </View>
      </Group>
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
              sub={now ? `RM ${rm(now.commitments)} a month` : null}
              onPress={change("commits")}
              testID="settings-commits"
            />
            <Tile
              art="jar"
              title={NAMES.save}
              sub={now ? `RM ${rm(now.keepAmount)} a month` : null}
              onPress={change("save")}
              testID="settings-save"
            />
          </View>
        </Group>
      ) : null}
      <Group title="Connections">
        <View style={styles.list}>
          <Row
            label="Claude"
            value={claude.length ? "Connected" : "Not connected"}
            onPress={onClaude}
            last
            testID="settings-claude"
          />
        </View>
      </Group>
      <Group title="About">
        <View style={styles.list}>
          {canEdit ? (
            <Row
              label="Name"
              value={app.name}
              onPress={() => router.push(identityHref(app.slug))}
              testID="structure-identity"
            />
          ) : null}
          <Row label="Template version" value={String(app.templateRevision ?? 1)} testID="settings-version" />
          <Row label="Author" value={AUTHOR} testID="settings-author" />
          <Row label="Created" value={fullDate(isoInAppZone(app.createdAt).slice(0, 10))} testID="settings-created" />
          <Row label="Storage used" value={storage.size} last testID="settings-storage" />
        </View>
      </Group>
      {canEdit ? (
        <View style={styles.list}>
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

const styles = StyleSheet.create({
  view: { gap: 16 },
  group: { gap: 8 },
  groupTitle: {
    paddingHorizontal: 16,
    fontFamily: FONTS.regular,
    fontSize: 14,
    lineHeight: 18,
    color: SECONDARY_TEXT,
  },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  tile: { padding: 16, borderRadius: 20, borderCurve: "continuous", backgroundColor: COLORS.surface },
  // Two to a row: half the row, less half the 12 between them.
  tileHalf: { flexBasis: "47%", flexGrow: 1, minHeight: 144 },
  tileWide: { width: "100%", flexDirection: "row", alignItems: "center", gap: 16 },
  tileGo: { position: "absolute", top: 16, right: 16 },
  tileWords: { flex: 1, minWidth: 0, paddingRight: 24, gap: 2 },
  tileTitle: {
    paddingTop: 12,
    fontFamily: FONTS.semibold,
    fontSize: 17,
    lineHeight: 22,
    letterSpacing: -0.2,
    color: COLORS.ink,
  },
  tileTitleWide: { paddingTop: 0 },
  tileSub: { marginTop: 2, fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20, color: COLORS.ink2 },
  list: { borderRadius: 20, borderCurve: "continuous", paddingHorizontal: 16, backgroundColor: COLORS.surface },
  row: { minHeight: 52, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  line: { borderBottomWidth: 1, borderBottomColor: COLORS.line },
  label: { fontFamily: FONTS.regular, fontSize: 17, lineHeight: 22, color: COLORS.ink },
  bad: { color: COLORS.over },
  right: { flexShrink: 1, flexDirection: "row", alignItems: "center", gap: 4 },
  words: { flexShrink: 1, fontFamily: FONTS.regular, fontSize: 17, lineHeight: 22, color: SECONDARY_TEXT },
});
