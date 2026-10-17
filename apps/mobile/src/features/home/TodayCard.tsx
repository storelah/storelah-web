// Home's Today card: what the selected app holds for today (today's entries with their sum, or a to-do app's open
// tasks), the capture rows of what is being saved right now on top, and a link to everything ("19 >", the app's data).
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
import { FONTS, GLANCE, HOME, RADII, SPACE, TYPE, useInk } from "@/ui/tokens";

import { useBinHandOff } from "./BinFlight";
import { rowsThatFit } from "./layout";
import { homeStage, stillSaving, todayList, todoCard, todoList, type TodayItem, type TodayList } from "./today";

const ROW_HEIGHT = GLANCE.row;
/** The card's foot under its last row. */
const CARD_FOOT = SPACE.sm;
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
 * rows as tall as its first one is drawn. At least one, so a capture on its way always shows.
 */
function useRowRoom(room: number | undefined) {
  const [head, setHead] = useState(48);
  const [row, setRow] = useState<number>(ROW_HEIGHT);
  const onHead = useCallback((e: LayoutChangeEvent) => setHead(e.nativeEvent.layout.height), []);
  const onRow = useCallback((e: LayoutChangeEvent) => setRow(Math.max(ROW_HEIGHT, e.nativeEvent.layout.height)), []);
  const rows = room == null ? TODAY_ROWS : rowsThatFit(room - head - CARD_FOOT, row, 1, TODAY_ROWS);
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
  const empty = read && jobs.length === 0 && ghosts.length === 0 && list.items.length === 0;

  return (
    <View style={styles.card} testID="home-today">
      <View style={styles.head} onLayout={onHead}>
        <Text style={styles.headText} tone="ink3" numberOfLines={1} accessibilityRole="header">
          {list.label}
          {list.total && read ? (
            <Text style={styles.headText} tone="ink2" tabular>
              {` · ${list.total}`}
            </Text>
          ) : null}
        </Text>
        {total != null ? (
          <PressableScale
            onPress={onOpenAll}
            accessibilityRole="link"
            accessibilityLabel={`All ${total} in ${bundle.app.name}`}
            testID="home-today-all"
            style={styles.more}
          >
            <Text style={styles.headText} tone="ink3" tabular>
              {String(total)}
            </Text>
            <Icon name="chevronRight" size={16} tone="ink3" strokeWidth={1.7} />
          </PressableScale>
        ) : null}
      </View>
      {jobs.map((card, i) => (
        <JobRow
          key={card.key}
          card={card}
          onDismiss={onDismiss}
          listAt={listAt}
          onLayout={i === 0 ? onRow : undefined}
        />
      ))}
      {ghosts.map((p) => (
        <Row key={p.captureId} lead={<Ring />} title={`“${p.transcript}”`} meta={NOTIFICATION_STATUS.working} />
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
      <View style={styles.head} onLayout={onHead} />
      {jobs.map((card) => (
        <JobRow key={card.key} card={card} onDismiss={onDismiss} listAt={0} />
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
  onLayout?: (e: LayoutChangeEvent) => void;
};

const ItemRow = memo(function ItemRow({ item, todo, onRemove, onLayout }: ItemRowProps) {
  const fresh = useFreshRow(item.id);
  const amount = item.trailing ? (
    todo ? (
      // Late reads in the words ("2d overdue"), as the design keeps every due label quiet on the band.
      <Text style={styles.due} tone="ink2" numberOfLines={1} accessible={false}>
        {item.trailing}
      </Text>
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
  /** The first row reports its height: the card counts its room in rows that tall. */
  onLayout?: (e: LayoutChangeEvent) => void;
};

const JobRow = memo(function JobRow({ card, onDismiss, listAt, onLayout }: JobRowProps) {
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
  testID?: string;
};

function Row({ lead, title, meta, metaTone = "ink3", trailing, label, trailingLabel, testID }: RowProps) {
  return (
    <View style={styles.row}>
      <View
        style={styles.body}
        accessible
        accessibilityLabel={label ?? [title, meta, trailingLabel].filter(Boolean).join(", ")}
        accessibilityLiveRegion={testID ? "polite" : undefined}
        testID={testID}
      >
        <View style={styles.lead}>{lead}</View>
        <View style={styles.text}>
          <Text numberOfLines={1}>{title}</Text>
          {meta ? (
            <Text variant="caption" tone={metaTone} numberOfLines={1}>
              {meta}
            </Text>
          ) : null}
        </View>
      </View>
      {trailing}
    </View>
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
  card: {
    marginHorizontal: SPACE.md,
    paddingHorizontal: SPACE.md,
    paddingBottom: CARD_FOOT,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
    backgroundColor: HOME.card,
  },
  head: {
    minHeight: 48,
    paddingTop: SPACE.md,
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: SPACE.sm,
  },
  headText: { fontFamily: FONTS.medium, fontSize: TYPE.md, lineHeight: 20 },
  more: { flexDirection: "row", alignItems: "center", gap: SPACE.xs },
  row: { minHeight: ROW_HEIGHT, flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  body: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  lead: { width: 20, alignItems: "center" },
  text: { flex: 1, minWidth: 0 },
  due: { fontFamily: FONTS.medium, fontSize: TYPE.md, lineHeight: 20 },
  dismiss: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
  bar: { flex: 1 },
});
