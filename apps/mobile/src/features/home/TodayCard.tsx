// Home's Today list: what the selected app holds for today (today's entries with their sum, or a to-do app's open
// tasks), the capture rows of what is being saved right now on top. It sits straight on the dark band, no card: its
// head says what the list is in plain words ("Saved in Money" over "Today · RM 121.00", "To do in To-dos" over
// "3 open") beside the table's count in quiet words ("26 ›"), which opens the table's full list (the app's data); a
// hairline under the head and between the rows, none after the last.
// The capture rows are the dock's cards (features/capture/queue.ts), drawn inline instead of floating over the page, in
// the floating card's own words (homeStage): a ring, what was heard and the step the server is on ("Understanding what
// you want", "Choosing where to save", then "Saving…" once it is in its table), a tick once saved, then gone, leaving
// the entry in the list. An entry still being saved with no card here (sent from elsewhere) reads "Saving…" too. Their
// look, haptics and VoiceOver announcements are the floating cards' own (ENDING_LOOK, useCardOutcome); one that ended
// without a save stays FAILED_STAY_MS and can be dismissed.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import Svg, { Circle } from "react-native-svg";

import type { CaptureCard } from "@storelah/shared/capture/queue-core";
import { NOTIFICATION_STATUS } from "@storelah/shared/logs/notification";
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import { TODAY_ROWS } from "@storelah/shared/records/shape";

import {
  cardAppSlug,
  cardEnding,
  cardLabel,
  cardTitle,
  dismissCard,
  ENDING_LOOK,
  useCardOutcome,
} from "@/features/capture/JobCardStack";
import type { AppBundle } from "@/lib/api/queries/apps";
import { useOverviewData } from "@/lib/api/queries/data";
import { useCollectionSummary, type CollectionSummary } from "@/lib/api/queries/summary";
import { FreshRemoveButton, useRemoveFresh } from "@/renderer/FreshRemove";
import { Badge, COMPACT_ROW_HEIGHT, dueTone, ListItem } from "@/renderer/ListItem";
import { FILED_REST_MS } from "@/store/dock";
import { useFreshRow } from "@/store/fresh";
import { mergePending, useRoutedEntries } from "@/store/pending";
import { label as platformLabel } from "@/ui/copy";
import { Icon } from "@/ui/Icon";
import { FADE_IN, FADE_OUT } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { QuietToast } from "@/ui/Toast";
import { FONTS, HOME, RADII, SPACE, TYPE, useInk } from "@/ui/tokens";

import { useBinHandOff } from "./BinFlight";
import { rowsThatFit } from "./layout";
import { homeStage, stillSaving, todayList, todoCard, todoList, type TodayItem, type TodayList } from "./today";

/** Every row's height: the compact list row's, with or without a second line, so the rows that fit are counted exactly. */
const ROW_HEIGHT = COMPACT_ROW_HEIGHT;
/**
 * The head's two lines (22 pt each), held by its words' box (not the head, whose padding is in its height): a head
 * still loading, or with no second line, is as tall as one with both, so its rows land where the list's will.
 */
const HEAD_MIN = 44;
/** The longest a filed row waits for the list to show its entry. */
const LIST_WAIT_MS = 4_000;

type Props = {
  bundle: AppBundle;
  collection: AppBundle["collections"][number];
  cards: readonly CaptureCard[];
  onDismiss: (key: string) => void;
  /** Opens the app's full list (its data view). */
  onOpenAll: () => void;
  /**
   * The height the card may take (pt): under the sheet, above the tab bar. It lists as many whole rows as fit, never a
   * row cut in half; unknown, up to TODAY_ROWS.
   */
  room?: number;
};

/**
 * How many rows the card has room for: from `room`, less its head and foot as drawn (they grow with the text size), in
 * rows as tall as its first one is drawn (every row is as tall: ROW_HEIGHT, or more with larger text). At least one, so a capture on its way always shows.
 */
function useRowRoom(room: number | undefined) {
  const [head, setHead] = useState(HEAD_MIN + SPACE.sm);
  const [row, setRow] = useState<number>(ROW_HEIGHT);
  const onHead = useCallback((e: LayoutChangeEvent) => setHead(e.nativeEvent.layout.height), []);
  const onRow = useCallback((e: LayoutChangeEvent) => setRow(Math.max(ROW_HEIGHT, e.nativeEvent.layout.height)), []);
  const rows = room == null ? TODAY_ROWS : rowsThatFit(room - head, row, 1, TODAY_ROWS);
  return { rows, onHead, onRow };
}

export function TodayCard({ bundle, collection, cards, onDismiss, onOpenAll, room: space }: Props) {
  const { rows, onHead, onRow } = useRowRoom(space);
  const summary = useCollectionSummary(collection.id);
  const { list, loading, failed: failedRead, listAt, retry } = useTodayRead(bundle, collection, summary);
  const routed = useRoutedEntries();
  const fresh = useRemoveFresh(collection.id);
  // A capture with its own row is not also a pending row.
  const busy = new Set(cards.map((c) => c.captureId).filter(Boolean));
  const pending = mergePending(collection.id, routed, summary.data?.pending).filter((p) => !busy.has(p.captureId));
  // A routed entry that then ended another way (held, or not filled in) gets a card of its own (`<key>:final`): the
  // routed row it replaces goes, as the floating card would have flown off already.
  useEffect(() => {
    for (const c of cards)
      if (c.routed && !c.result && cards.some((o) => o.key === `${c.key}:final`)) dismissCard(c.key, onDismiss);
  }, [cards, onDismiss]);
  // Newest first, as the list below them.
  const jobs = [...cards].reverse().slice(0, rows);
  const room = Math.max(0, rows - jobs.length);
  const ghosts = pending.slice(0, room);
  // An entry just removed with its × leaves at once, before the list is read again.
  const items = list.items.filter((i) => !fresh.gone.has(i.id)).slice(0, Math.max(0, room - ghosts.length));
  const total = summary.data?.total;
  // Until the list is read it is built from nothing: no total and no empty line ("0 open", "RM 0.00") before it lands.
  const read = !loading && !failedRead;
  // Every row but the card's last has a hairline under it; the placeholder below a capture row counts as a row.
  const count = jobs.length + ghosts.length + items.length;
  const parted = (at: number) => at < count - 1 || (loading && at < count);
  const empty = read && jobs.length === 0 && ghosts.length === 0 && list.items.length === 0;

  const sub = [list.when, read ? list.total : null].filter(Boolean).join(" · ");
  return (
    <View style={styles.card} testID="home-today">
      <View style={styles.head} onLayout={onHead} testID="home-today-head">
        <View style={styles.title} accessible accessibilityRole="header">
          <Text style={styles.headText} tone="ink" numberOfLines={1}>
            {`${list.label} in ${bundle.app.name}`}
          </Text>
          {sub ? (
            <Text style={styles.subText} tone="ink2" tabular numberOfLines={1}>
              {sub}
            </Text>
          ) : null}
        </View>
        <PressableScale
          onPress={onOpenAll}
          accessibilityRole="link"
          accessibilityLabel={
            total != null ? `${collection.label}, all ${total} in ${bundle.app.name}` : `All ${collection.label}`
          }
          accessibilityHint="Shows the full list"
          testID="home-today-all"
          style={styles.more}
        >
          {total != null ? (
            <Text style={styles.countText} tone="ink3" tabular numberOfLines={1}>
              {String(total)}
            </Text>
          ) : null}
          <Icon name="chevronRight" size={18} tone="ink3" strokeWidth={1.7} />
        </PressableScale>
      </View>
      {jobs.map((card, i) => (
        <JobRow
          key={card.key}
          card={card}
          onDismiss={onDismiss}
          listAt={listAt}
          divider={parted(i)}
          onLayout={i === 0 ? onRow : undefined}
        />
      ))}
      {ghosts.map((p, i) => (
        <Row
          key={p.captureId}
          lead={<Ring />}
          title={`“${p.transcript}”`}
          meta={NOTIFICATION_STATUS.working}
          divider={parted(jobs.length + i)}
        />
      ))}
      {loading ? <Placeholder rows={Math.min(2, rows)} /> : null}
      {failedRead ? (
        <View style={styles.row} testID="home-today-error">
          <Text tone="ink3" style={styles.text} numberOfLines={2}>
            {`${bundle.app.name} did not load.`}
          </Text>
          <PressableScale
            onPress={retry}
            accessibilityRole="button"
            accessibilityLabel={platformLabel("Try Again")}
            testID="home-today-retry"
          >
            <Text style={styles.due} tone="ink">
              {platformLabel("Try Again")}
            </Text>
          </PressableScale>
        </View>
      ) : null}
      {items.map((item, i) => (
        <ItemRow
          key={item.id}
          item={item}
          todo={list.kind === "todo"}
          onRemove={fresh.remove}
          divider={parted(jobs.length + ghosts.length + i)}
          onLayout={i === 0 && jobs.length === 0 ? onRow : undefined}
        />
      ))}
      {empty ? (
        <View style={styles.row}>
          <Text tone="ink3">{list.kind === "todo" ? "Nothing open" : "Nothing yet today"}</Text>
        </View>
      ) : null}
      {fresh.toast ? <QuietToast message={fresh.toast} testID="home-today-toast" /> : null}
    </View>
  );
}

type TodayRead = {
  list: TodayList;
  loading: boolean;
  /** The read failed with nothing to show: said, never drawn as an empty day. */
  failed: boolean;
  /** When the list last came back from the server (ms). */
  listAt: number;
  retry: () => void;
};

const NO_ENTRIES: CollectionSummary["today"] = { rows: [], sum: null };

/**
 * What the card lists, from a read the server makes for it: nothing is filtered or summed here. A to-do table lists
 * its Upcoming card's own rows (the Overview batch the sheet reads too: one request, and "open" is what that card
 * shows). Any other table lists its summary's `today` (today's newest entries and the day's sum, one SQL read).
 */
function useTodayRead(
  bundle: AppBundle,
  collection: Props["collection"],
  summary: ReturnType<typeof useCollectionSummary>,
): TodayRead {
  const todo = useMemo(() => todoCard(collection, bundle.components), [collection, bundle.components]);
  const overview = useOverviewData(bundle.app.slug, undefined, { enabled: todo != null });
  const result = todo ? overview.data?.components[todo.id] : undefined;
  const today = summary.data?.today;
  const list = useMemo(() => {
    if (!todo) return todayList(collection, today ?? NO_ENTRIES);
    const due = result?.ok ? (result.data as ComponentDataByType["upcoming"]) : [];
    return todoList(collection, todo, due, bundle.today);
  }, [todo, collection, today, result, bundle.today]);
  const query = todo ? overview : summary;
  return {
    list,
    loading: query.isPending,
    failed: (query.isError && !query.data) || result?.ok === false,
    listAt: query.dataUpdatedAt,
    retry: () => void query.refetch(),
  };
}

/**
 * The card while the selected app is still loading: its capture rows (so a capture in progress keeps its row when Home
 * moves to another app) over a placeholder for the list.
 */
export function TodayCardLoading({ cards, onDismiss, room: space }: Pick<Props, "cards" | "onDismiss" | "room">) {
  const { rows, onHead } = useRowRoom(space);
  const jobs = [...cards].reverse().slice(0, rows);
  return (
    <View style={styles.card} testID="home-today-loading-card">
      <View style={styles.head} onLayout={onHead} testID="home-today-head">
        <View style={styles.title}>
          <Skeleton height={14} radius={RADII.sm} style={styles.headBar} />
        </View>
      </View>
      {jobs.map((card, i) => (
        <JobRow
          key={card.key}
          card={card}
          onDismiss={onDismiss}
          listAt={0}
          divider={i < jobs.length - 1 || jobs.length < rows}
        />
      ))}
      {jobs.length < rows ? <Placeholder rows={Math.min(2, rows - jobs.length)} /> : null}
    </View>
  );
}

type ItemRowProps = {
  item: TodayItem;
  todo: boolean;
  /** Removes the entry: offered by its × for a moment after a capture saved it (store/fresh.ts). */
  onRemove: (id: string) => void;
  divider?: boolean;
  onLayout?: (e: LayoutChangeEvent) => void;
};

const ItemRow = memo(function ItemRow({ item, todo, onRemove, divider, onLayout }: ItemRowProps) {
  const fresh = useFreshRow(item.id);
  const amount = item.trailing ? (
    todo ? (
      // The due day as the list views badge it: late in red, today in blue, later grey.
      <Badge tone={dueTone(item.due ?? "neutral")}>{item.trailing}</Badge>
    ) : (
      <Text tabular numberOfLines={1} accessible={false}>
        {item.trailing}
      </Text>
    )
  ) : null;
  return (
    <Animated.View
      entering={FADE_IN}
      exiting={fresh ? FADE_OUT : undefined}
      onLayout={onLayout}
      testID={`home-today-row-${item.id}`}
    >
      <Row
        lead={todo ? <Icon name="circle" size={20} tone="ink3" strokeWidth={1.5} /> : null}
        title={item.title}
        meta={item.meta}
        trailingLabel={item.trailing}
        divider={divider}
        trailing={
          <>
            {amount}
            {fresh ? (
              <FreshRemoveButton onPress={() => onRemove(item.id)} testID={`home-today-remove-${item.id}`} />
            ) : null}
          </>
        }
      />
    </Animated.View>
  );
});

/** One capture on its way, inline: the ring while it works, then how it ended; filed ones leave after a moment. */
type JobRowProps = {
  card: CaptureCard;
  onDismiss: (key: string) => void;
  /** When the list below last came back from the server (ms): the row stays until it has, after the save. */
  listAt: number;
  divider?: boolean;
  /** The first row reports its height: the card counts its room in rows that tall. */
  onLayout?: (e: LayoutChangeEvent) => void;
};

const JobRow = memo(function JobRow({ card, onDismiss, listAt, divider, onLayout }: JobRowProps) {
  // Routed: the entry is in its table but still being filled in. The row stays (the floating card flies off here) so
  // nothing blinks out before the entry itself lands in the list; it ticks once the save is final.
  const routed = stillSaving(card);
  const filed = card.state === "filed" && !routed;
  const failed = card.state === "failed";
  /** How it ended, drawn as the floating card draws it; a routed row is still on its way here. */
  const ending = routed ? null : cardEnding(card);
  const status = homeStage(card);
  const outcome = failed && card.error ? `${status}. ${card.error}` : status;
  // Felt and announced when the row draws its tick, not when the card is routed (it still says "Saving…" then).
  const latest = useCardOutcome(routed ? { ...card, state: "thinking" } : card, outcome, onDismiss);
  // Filed: the tick rests long enough to be read, then the row gives way to the entry itself, once the list has been
  // read again since the save (so the entry is there to take its place), or after LIST_WAIT_MS whatever happens.
  // As it goes, its paper crumples and flies into the app's name in the switcher (BinFlight.tsx).
  const filedAt = useRef<number | null>(null);
  const reduced = useReducedMotion();
  const { ref: self, bin } = useBinHandOff();
  const title = cardTitle(card) ?? (card.kind === "voice" ? "Recording" : "Entry");
  const slug = cardAppSlug(card);
  useEffect(() => {
    if (!filed) return;
    filedAt.current ??= Date.now();
    const listed = listAt >= filedAt.current;
    const leave = () =>
      void bin({ key: card.key, slug, title, reduced }).finally(() => dismissCard(card.key, latest.current));
    const timer = setTimeout(leave, listed ? FILED_REST_MS : LIST_WAIT_MS);
    return () => clearTimeout(timer);
  }, [filed, listAt, card.key, latest, bin, slug, title, reduced]);
  const lead = ending ? (
    <Icon name={ENDING_LOOK[ending].icon} size={20} tone={ENDING_LOOK[ending].tone} strokeWidth={2} />
  ) : (
    <Ring />
  );
  return (
    <Animated.View
      ref={self}
      collapsable={false}
      entering={FADE_IN}
      testID={`job-card-${card.key}`}
      onLayout={onLayout}
    >
      <Row
        lead={lead}
        title={cardTitle(card) ?? (card.kind === "voice" ? "Recording" : "Entry")}
        meta={failed && card.error ? `${status}. ${card.error}` : status}
        metaTone={ending === "failed" ? "bad" : "ink3"}
        // Everything the floating card would say (its waiting and late notes too), read as one element.
        label={cardLabel(card, cardTitle(card), status)}
        divider={divider}
        testID={`job-card-body-${card.key}`}
        trailing={
          failed || card.waiting ? (
            <PressableScale
              onPress={() => dismissCard(card.key, onDismiss)}
              accessibilityRole="button"
              accessibilityLabel="Dismiss"
              testID={`job-card-dismiss-${card.key}`}
              style={styles.dismiss}
            >
              <Icon name="close" size={14} tone="ink3" strokeWidth={2} />
            </PressableScale>
          ) : null
        }
      />
    </Animated.View>
  );
});

type RowProps = {
  lead: React.ReactNode;
  title: string;
  meta?: string;
  metaTone?: "ink3" | "bad";
  trailing?: React.ReactNode;
  /** What VoiceOver reads for the row; its words by default. */
  label?: string;
  /** The trailing words (an amount, a due day), read with the row. */
  trailingLabel?: string;
  /** The hairline under the row: every row but the card's last. */
  divider?: boolean;
  testID?: string;
};

/** One row of the card: the list rows every list view draws (renderer/ListItem.tsx), compact so more of them fit. */
function Row({ lead, title, meta, metaTone = "ink3", trailing, label, trailingLabel, divider, testID }: RowProps) {
  return (
    <ListItem
      lead={lead ?? <View />}
      title={title}
      secondary={meta}
      secondaryTone={metaTone}
      trailing={trailing}
      divider={divider}
      dividerFull
      pad="compact"
      accessibilityLabel={label ?? [title, meta, trailingLabel].filter(Boolean).join(", ")}
      live={!!testID}
      testID={testID}
    />
  );
}

/** Work in progress: a grey ring with a blue arc going round (standing still under Reduce Motion). */
function Ring() {
  const ink = useInk();
  const reduced = useReducedMotion();
  const turn = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    turn.set(withRepeat(withTiming(1, { duration: 900, easing: Easing.linear }), -1, false));
    return () => cancelAnimation(turn);
  }, [reduced, turn]);
  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get() * 360}deg` }] }));
  return (
    <Animated.View style={spin} testID="home-ring">
      <Svg width={20} height={20} viewBox="0 0 20 20">
        <Circle cx={10} cy={10} r={9} fill="none" stroke={ink.ink3} strokeWidth={2} />
        <Circle
          cx={10}
          cy={10}
          r={9}
          fill="none"
          stroke={HOME.active}
          strokeWidth={2}
          strokeLinecap="round"
          strokeDasharray="12.44 56.55"
          rotation={-90}
          origin="10, 10"
        />
      </Svg>
    </Animated.View>
  );
}

function Placeholder({ rows = 2 }: { rows?: number }) {
  return (
    <View testID="home-today-loading">
      {Array.from({ length: rows }, (_, i) => i).map((i) => (
        <View key={i} style={styles.row}>
          <View style={styles.lead} />
          <Skeleton height={14} radius={RADII.sm} style={styles.bar} />
        </View>
      ))}
    </View>
  );
}

// The list is short (as many rows as fit, TODAY_ROWS at most) and never scrolls: plain views, no list virtualisation.
const styles = StyleSheet.create({
  // No card: the list sits on the band, its edges level with the switcher's.
  card: { marginHorizontal: SPACE.md },
  // Its two lines over the hairline that parts it from the rows.
  head: {
    paddingBottom: SPACE.sm,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: HOME.hairline,
  },
  headText: { fontFamily: FONTS.semibold, fontSize: 17, lineHeight: 22 },
  subText: { fontSize: TYPE.lg, lineHeight: 22 },
  // Two lines tall whatever it holds (HEAD_MIN): the loading bar and a lone line sit in its middle.
  title: { flex: 1, minWidth: 0, minHeight: HEAD_MIN, justifyContent: "center" },
  headBar: { width: 140 },
  more: { minHeight: 32, flexDirection: "row", alignItems: "center", gap: SPACE.xs },
  countText: { fontSize: TYPE.lg, lineHeight: 22, maxWidth: 100 },
  row: { minHeight: ROW_HEIGHT, flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  lead: { width: 20, alignItems: "center" },
  text: { flex: 1, minWidth: 0 },
  due: { fontFamily: FONTS.medium, fontSize: TYPE.md, lineHeight: 20 },
  dismiss: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
  bar: { flex: 1 },
});
