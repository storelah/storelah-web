// The capture cards stacked just above the mic (`poc.html` v70 .mic-job; web CaptureDock JobCard): one per capture on
// its way, newest nearest the mic, on every page (Home's too). What was said leads, with a blue percentage counting up
// on its right; under them the bar rides a gentle wave, a checkpoint per stage ("Sending", "Understanding", "Saving"),
// paced from the capture's real steps (CaptureProgress.tsx, progress.ts). The card stays where it is until the entry is
// saved (HIG progress indicators: determinate, always moving, in one place): then the bar runs to the end, turns green,
// rests FILED_REST_MS, and moves on. On Home with its app's list in view (Home glides there once the app is decided,
// HomeScreen) it travels down into the list and becomes its saved row (store/landing.ts, TodayCard's JobRow), which
// then crumples into the app's name (BinFlight); anywhere else it flies into its app's card or icon (fly.ts), or lifts
// away.
//
// On Home's Shelf (board v92, round 69: Home glides to the app's poster once it is decided) the card doesn't move: a
// chip with the entry's title lifts off it and is tossed into the poster (DropChip.tsx) while the card fades where it
// is; the poster bounces as it lands and the new row leads Recently added, washed (store/recent-wash.ts). Under Reduce
// Motion there is no toss and no bounce: the card fades and the row is washed.
//
// A card waiting to be sent says why (no connection, signed out), and a card that ended without a save reads as its
// Notifications row does (unsavedOf), in place of the bar: amber when it waits on the person ("Choose where to save",
// "Add details"), quiet when they discarded it, red only when it failed. It stays FAILED_STAY_MS and can be dismissed
// sooner (informational only: one waiting on the person is finished in Notifications, so nothing on it needs an action
// now).
//
// Captures the server held back for the week's Entries quota (round 88: the phone's count was behind) draw no card of
// their own: ONE card says the week's entries are used, with Upgrade (the upgrade sheet) and ×, however many there are,
// and only for one refused here and now. They stay on the phone and go once the week resets, as before.
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AccessibilityInfo, ActivityIndicator, Dimensions, Platform, StyleSheet, View } from "react-native";
import Animated, {
  FadeIn,
  FadeOut,
  LinearTransition,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { cardStage, stepLabel, unsavedOf, type Unsaved } from "@storelah/shared/capture/capture-stage";
import { rowName } from "@storelah/shared/capture/held-places";
import type { FieldDTO } from "@storelah/shared/domain/dto";

import { useFlowToast } from "@/features/numbers/FlowToast";
import { haptic } from "@/ui/haptics";
import { Icon, type IconName } from "@/ui/Icon";
import { EASE_OUT, KEEP_UNDER_REDUCE_MOTION } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { CAPTURE_CARD, CAPTURE_CARD_SHADOW, FONTS, SPACE, useSchemed, useTheme, type Tone } from "@/ui/tokens";
import { sheetToCome, useHeldSheetStore } from "@/features/capture/held/sheet-store";
import { heldSaveLine, useHeldSaves } from "@/features/capture/held/saves";
import { binTarget, remeasureBinTarget, type BinTarget } from "@/store/bin-targets";
import { FAILED_STAY_MS, FILED_REST_MS } from "@/store/dock";
import { homeListsApp, useHomeStore } from "@/store/home";
import { washRows } from "@/store/recent-wash";
import { landingRow, useLanding } from "@/store/landing";
import type { WindowRect } from "@/ui/Menu";
import { measureInWindow } from "@/ui/measure";

import { Percent, ProgressWave, usePacedProgress } from "./CaptureProgress";
import { tossChip } from "./DropChip";
import { bounce, planFly, useFlight } from "./fly";
import { FINISH_MS, forgetPace, savedAt, showsBar } from "./progress";
import type { CaptureCard } from "./queue";
import { usedUpWords, type Usage } from "./quota";

/** At most this many cards show at once (the newest); older ones wait their turn below the fold of the stack. */
export const MAX_VISIBLE_CARDS = 3;

const ENTER_MS = 200;
const EXIT_MS = 120;
/** Opacity only, so it stays under Reduce Motion; the reflow (`layout`) does not. */
const CARD_IN = FadeIn.duration(ENTER_MS).easing(EASE_OUT).reduceMotion(KEEP_UNDER_REDUCE_MOTION);
const CARD_OUT = FadeOut.duration(EXIT_MS).easing(EASE_OUT).reduceMotion(KEEP_UNDER_REDUCE_MOTION);

/** The words on a card still on its way to the server: kept in the outbox, so it is safe to close the app. */
function sendingLabel(card: Pick<CaptureCard, "waiting" | "kind">): string {
  switch (card.waiting) {
    case "offline":
      return "Waiting for a connection";
    case "limited":
      return "Waiting to send";
    case "signed-out":
      return "Sign in to send it";
    default:
      return card.kind === "voice" ? "Uploading" : "Sending";
  }
}

/** An entry's name: the shared rowName (web CaptureResult), so a run reads as its place, not its note. */
export function entryName(fields: readonly Pick<FieldDTO, "key" | "type">[], data: Record<string, unknown>): string {
  return rowName(fields, data);
}

/** The card's first line: the saved entries once filed, else what was heard or typed. */
export function cardTitle(card: CaptureCard): string | null {
  const filed = card.state === "filed";
  const fields = card.result?.collection?.fields ?? [];
  const names = (card.result?.capture.entries ?? []).map((e) => entryName(fields, e));
  if (filed && names.length) return names.length > 1 ? `${names.length} entries: ${names.join(", ")}` : names[0];
  if (card.heard) return `“${card.heard}”`;
  return filed ? "Saved" : null;
}

/**
 * The status line: the step in words, or how it ended (without a save, as its Notifications row says it: what it waits
 * on the person for, "Discarded", else "Couldn't save").
 */
export function cardStatus(card: CaptureCard): string {
  if (card.state === "sending") return sendingLabel(card);
  if (card.state === "failed") return unsavedOf(card).text;
  if (card.state === "filed") {
    // A change says which table it changed; anything else, once saved, the table it is in.
    const changed = card.result?.changed;
    if (changed) return `Changed in ${changed.table}`;
    const home = card.result?.collection?.label ?? null;
    return home ? `Saved to ${home}` : "Saved";
  }
  return stepLabel(card.stage, card.stageDetail);
}

/** How a card ended: saved, or, without a save, its Notifications row's state (unsavedOf). */
export type CardEnding = "filed" | Unsaved["state"];

/** How a card ended, or null while it is still on its way. */
export function cardEnding(card: CaptureCard): CardEnding | null {
  if (card.state === "filed") return "filed";
  return card.state === "failed" ? unsavedOf(card).state : null;
}

/**
 * How an ended card is drawn, here and as its row in Home's Today card: its mark, and the tone of its words. Only a
 * failure is red; waiting on the person is the Notifications row's amber with the words in ink; a discard is quiet.
 */
export const ENDING_LOOK: Record<CardEnding, { icon: IconName; tone: Tone; words: Tone }> = {
  filed: { icon: "checkCircle", tone: "ok", words: "ok" },
  needs: { icon: "help", tone: "warn", words: "ink" },
  discarded: { icon: "minus", tone: "ink3", words: "ink3" },
  failed: { icon: "error", tone: "bad", words: "bad" },
  // The mic only adds: it meant to change something, so nothing changed. A warning, in ink, never a failure.
  refused: { icon: "info", tone: "warn", words: "ink" },
};

type Props = {
  cards: readonly CaptureCard[];
  onDismiss: (key: string) => void;
  /**
   * The page stays where it is (Notifications, round 75): a saved card fades where it is, with no glide and no toss,
   * and a toast says where it was saved ("Saved to Personal").
   */
  stay?: boolean;
  /** This week's Entries quota when the phone knows it is used up: the cards it holds back become one (round 88). */
  full?: Usage | null;
  /** Opens the upgrade sheet, from that one card. */
  onUpgrade?: () => void;
};

/** A capture the server holds back for the week's quota: waiting out its Retry-After while the quota is used up. */
export const heldForQuota = (card: Pick<CaptureCard, "state" | "waiting">, full: Usage | null | undefined) =>
  !!full && card.state === "sending" && card.waiting === "limited";

export function JobCardStack({ cards, onDismiss, stay = false, full, onUpgrade }: Props) {
  const reduced = useReducedMotion();
  const held = cards.filter((c) => heldForQuota(c, full));
  const rest = held.length ? cards.filter((c) => !heldForQuota(c, full)) : cards;
  // The one card, for a capture refused here and now; ones reported on a later visit wait silently.
  const quota = full && held.some((c) => !c.late) ? full : null;
  if (rest.length === 0 && !quota) return null;
  const shown = rest.slice(-(quota ? MAX_VISIBLE_CARDS - 1 : MAX_VISIBLE_CARDS));
  const layout = reduced ? undefined : LinearTransition.duration(ENTER_MS).easing(EASE_OUT);
  return (
    <View pointerEvents="box-none" style={styles.stack} testID="job-card-stack">
      {shown.map((card) => (
        <Animated.View key={card.key} entering={CARD_IN} exiting={CARD_OUT} layout={layout}>
          <JobCard card={card} onDismiss={onDismiss} reduced={reduced} stay={stay} />
        </Animated.View>
      ))}
      {quota ? (
        <Animated.View key="quota" entering={CARD_IN} exiting={CARD_OUT} layout={layout}>
          <QuotaCard
            quota={quota}
            onUpgrade={onUpgrade}
            onDismiss={() => held.forEach((c) => dismissCard(c.key, onDismiss))}
          />
        </Animated.View>
      ) : null}
    </View>
  );
}

/**
 * The one card for captures held back by the week's quota, in the capture card's shell: the week's entries are used,
 * Upgrade, and × (which puts away the cards it stands for; their entries still go once the week resets). VoiceOver
 * hears it as it comes, as a card's ending.
 */
function QuotaCard({ quota, onUpgrade, onDismiss }: { quota: Usage; onUpgrade?: () => void; onDismiss: () => void }) {
  const look = useSchemed(CAPTURE_CARD);
  const { brandInk } = useTheme();
  const words = usedUpWords(quota);
  useEffect(() => {
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(words);
  }, [words]);
  return (
    <View style={[styles.card, { backgroundColor: look.bg, boxShadow: cardShadow(look.edge) }]} testID="job-card-quota">
      <View style={styles.body}>
        <Text style={[styles.said, { color: look.ink }]} accessibilityLiveRegion="polite">
          {words}
        </Text>
        {onUpgrade ? (
          <PressableScale
            onPress={onUpgrade}
            accessibilityRole="button"
            accessibilityLabel="Upgrade"
            style={styles.upgrade}
            testID="job-card-quota-upgrade"
          >
            <Text style={[styles.upgradeWords, { color: brandInk }]}>Upgrade</Text>
          </PressableScale>
        ) : null}
      </View>
      <PressableScale
        onPress={onDismiss}
        accessibilityRole="button"
        accessibilityLabel="Dismiss"
        testID="job-card-quota-dismiss"
        style={styles.dismiss}
      >
        <Icon name="close" size={14} tone="ink3" strokeWidth={2} />
      </PressableScale>
    </View>
  );
}

/** Cards whose outcome haptic has played (by key), forgotten once the card is dismissed. */
const felt = new Set<string>();
/** Dismisses a card (here or as its saved row on Home), forgetting that its outcome was felt, its pace and its landing. */
export const dismissCard = (key: string, onDismiss: (key: string) => void) => {
  felt.delete(key);
  forgetPace(key);
  useLanding.getState().clear(key);
  onDismiss(key);
};
const dismiss = dismissCard;

/**
 * A capture's outcome, felt once when it lands, and only for a capture made here and now: success once saved, a
 * warning when it waits on the person or meant a change the mic refused (it only adds), an error only when it failed, and nothing for a discard (the person's own act,
 * felt on the Discard button). A card mounts again whenever the stack comes back (after typing or recording), scrolls
 * into the visible few or moves between the floating stack and Home's Today card, so what was felt is remembered by
 * key, not by this mount. iOS has no live regions, so VoiceOver hears the outcome as the haptic plays (Android's polite
 * live region on the card already speaks it). A layout effect, so the haptic plays in the frame that first draws the
 * tick. An ending without a save then clears itself after FAILED_STAY_MS (informational only), unless its sheet is
 * still to open: with the card gone, nothing would open it (a text field or a recording can hold it up for any time).
 */
export function useCardOutcome(card: CaptureCard, outcome: string, onDismiss: (key: string) => void) {
  const ending = cardEnding(card);
  const failed = card.state === "failed";
  const latest = useRef(onDismiss);
  useEffect(() => {
    latest.current = onDismiss;
  });
  useLayoutEffect(() => {
    if (card.late || !ending || felt.has(card.key)) return;
    felt.add(card.key);
    if (ending === "filed") haptic.success();
    else if (ending === "needs" || ending === "refused") haptic.warning();
    else if (ending === "failed") haptic.error();
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(outcome);
  }, [ending, card.late, card.key, outcome]);

  const sheetComing = useHeldSheetStore((s) => sheetToCome(card, s.offered));
  useEffect(() => {
    if (!failed || sheetComing) return;
    const timer = setTimeout(() => dismiss(card.key, latest.current), FAILED_STAY_MS);
    return () => clearTimeout(timer);
  }, [failed, sheetComing, card.key]);
  return latest;
}

/** Words shown under the status line; the card body is one accessible element, so its label carries them all. */
export const WAITING_NOTE = "Kept on this phone; it is sent as soon as it can be.";
export const LATE_NOTE = "While you were away";

/** The server's reason under an ended card's status, when it says more than the status (a refused change says it all). */
export const cardReason = (card: Pick<CaptureCard, "state" | "error">, status: string): string | null =>
  card.state === "failed" && card.error && card.error !== status ? card.error : null;

/** Everything the card body shows, in order, as VoiceOver reads it (Dismiss stays its own element beside it). */
export function cardLabel(card: CaptureCard, title: string | null, status: string): string {
  const ended = card.state === "filed" || card.state === "failed";
  return [
    title,
    status,
    cardReason(card, status),
    card.late && ended ? LATE_NOTE : null,
    card.waiting === "limited" ? card.error : null,
    card.waiting ? WAITING_NOTE : null,
  ]
    .filter(Boolean)
    .join(". ");
}

/**
 * Home's poster of `slug` when Home is in front on the Shelf: a saved capture's chip is tossed into it (board v92).
 * Null anywhere else (an app page, Notifications, a sheet over the tabs), or for an app with no poster.
 */
export function shelfPoster(slug: string | null): BinTarget | null {
  const target = binTarget(slug);
  const home = useHomeStore.getState();
  return target?.kind === "poster" && home.focused && home.appsPage ? target : null;
}

/** The chip's words: the saved entries' names, else what was said. */
export function chipTitle(card: CaptureCard): string {
  const fields = card.result?.collection?.fields ?? [];
  const names = (card.result?.capture.entries ?? []).map((e) => entryName(fields, e)).filter(Boolean);
  return names.length ? names.join(", ") : card.heard.trim() || "Saved";
}

/** The card's words sit this far in from its top left corner (its padding): the chip lifts off there. */
const WORDS_AT = { x: 16, y: 16 };

/**
 * A card whose capture changes an entry rather than adding one (a preview's "Edit by voice", or the dock's mic hearing
 * a change, round 76): it runs its stages to Saved where it is, with no glide Home and no flight into a poster.
 */
export const changesEntry = (card: Pick<CaptureCard, "recordId" | "result">) =>
  !!card.recordId || !!card.result?.changed;

/** The app a card's entry went to: the saved table's app, or (routed, still being filled in) the step's. None for a change. */
export function cardAppSlug(card: CaptureCard): string | null {
  if (changesEntry(card)) return null;
  return card.result?.collection?.appSlug ?? card.stageDetail?.appSlug ?? null;
}

type JobCardProps = { card: CaptureCard; onDismiss: (key: string) => void; reduced: boolean; stay?: boolean };

/** Setting down (`poc.html` micSetDown): the card becomes its row in SET_DOWN_MS, the row showing from ROW_SHOWS_MS. */
export const SET_DOWN_MS = 420;
export const ROW_SHOWS_MS = 300;
/** The card reaches the row's place and size this far through, then fades (its opacity's 1, 1, 0). */
const SET_DOWN_HOLD = 0.7;
/** The row's box the card lands in reaches past the row by this much at each side (`b.left - 12`, `b.width + 24`). */
const SET_DOWN_BLEED = 12;
const SET_DOWN_EASE = { duration: SET_DOWN_MS, easing: EASE_OUT };

/** The card's side of being set down in Home's list: its animated style, and `setDown` to send it into the row. */
function useSetDown() {
  const [clipped, setClipped] = useState(false);
  const on = useSharedValue(0);
  const t = useSharedValue(0);
  const box = useSharedValue({ dx: 0, dy: 0, w0: 0, w1: 0, h0: 0, h1: 0 });
  const style = useAnimatedStyle(() => {
    if (!on.get()) return {};
    const p = t.get();
    const b = box.get();
    return {
      width: b.w0 + (b.w1 - b.w0) * p,
      height: b.h0 + (b.h1 - b.h0) * p,
      opacity: p < SET_DOWN_HOLD ? 1 : 1 - (p - SET_DOWN_HOLD) / (1 - SET_DOWN_HOLD),
      // The stack stands on its foot, so the card's foot stays put as its height changes: moving its foot to the row's
      // moves its top there too.
      transform: [{ translateX: b.dx * p }, { translateY: b.dy * p }],
    };
  });
  const setDown = useCallback(
    (from: WindowRect, to: WindowRect) => {
      box.set({
        dx: to.x - SET_DOWN_BLEED - from.x,
        dy: to.y + to.height - (from.y + from.height),
        w0: from.width,
        w1: to.width + SET_DOWN_BLEED * 2,
        h0: from.height,
        h1: to.height,
      });
      on.set(1);
      t.set(withTiming(1, SET_DOWN_EASE));
      setClipped(true);
    },
    [box, on, t],
  );
  // Clipped only while it is set down: its words go as its height does (a clipped card loses its shadow, so not before).
  return { style: clipped ? [styles.clip, style] : style, setDown };
}

const JobCard = memo(function JobCard({ card, onDismiss, reduced, stay = false }: JobCardProps) {
  const look = useSchemed(CAPTURE_CARD);
  const { ink } = useTheme();
  const filed = card.state === "filed";
  const failed = card.state === "failed";
  const ending = cardEnding(card);
  // A choice made in the held drawer, saving in the background: "Saving…", then "Saved to Money" or "Couldn't save".
  const save = useHeldSaves((s) => (card.captureId && !filed ? s.saves[card.captureId] : undefined));
  const endLook = save
    ? save.state === "saving"
      ? null
      : ENDING_LOOK[save.state === "saved" ? "filed" : "failed"]
    : ending
      ? ENDING_LOOK[ending]
      : null;
  const title = cardTitle(card);
  const status = save ? heldSaveLine(save).text : cardStatus(card);
  const slug = cardAppSlug(card);
  const self = useRef<View>(null);
  /** Where the card sat when it was filed, in window coordinates (the start of its flight). */
  const from = useRef<WindowRect | null>(null);
  const { style: flying, launch } = useFlight();
  const { style: settingDown, setDown } = useSetDown();

  // The bar: from the capture's real steps, kept by the card's key, so a card drawn again carries on where it was.
  const bar = !save && showsBar(card);
  const stage = cardStage(card);
  const [finished, setFinished] = useState(false);
  const progress = usePacedProgress(card, reduced, bar && !finished);
  // Green: the bar stands full, whatever frame its clock last drew.
  useEffect(() => {
    if (finished) progress.set(1);
  }, [finished, progress]);
  // Saved: the bar runs to the end in FINISH_MS from when it was first seen saved (at once under Reduce Motion, or for a
  // card drawn again after that), then it all turns green.
  useEffect(() => {
    if (!filed || finished) return;
    const now = Date.now();
    const start = savedAt(card.key) ?? now;
    const timer = setTimeout(() => setFinished(true), reduced ? 0 : Math.max(0, start + FINISH_MS - now));
    return () => clearTimeout(timer);
  }, [filed, finished, reduced, card.key]);

  // Felt once when it lands (the landing in the app plays none); an ending without a save stays long enough to read,
  // then clears.
  const reason = cardReason(card, status);
  const outcome = reason ? `${status}. ${reason}` : status;
  const latest = useCardOutcome(card, outcome, onDismiss);

  // The card as it is now, read when it moves on (its entries and words are set once it is saved); and whether the page
  // stays (Notifications) as it moves on.
  const now = useRef(card);
  const staying = useRef(stay);
  useEffect(() => {
    now.current = card;
    staying.current = stay;
  });
  const say = useFlowToast((s) => s.say);

  // Saved and green: rest so it can be read, then move on. On Home with this app's list in view it is set down in the
  // list and becomes its saved row; else it flies into its app (or lifts away when the app is not on screen). Both ends
  // are measured as it turns green, so it starts on time from where the card and its app really are.
  useEffect(() => {
    if (!filed || !finished) return;
    void measureInWindow(self.current).then((rect) => {
      from.current = rect;
    });
    if (slug) remeasureBinTarget(slug);
    let gone = false;
    const fly = () => {
      const target = binTarget(slug);
      const plan = planFly({ reduced, from: from.current, to: target?.rect ?? null, window: Dimensions.get("window") });
      launch(plan, target?.pulse ?? null, () => dismiss(card.key, latest.current));
    };
    // Into its poster on the Shelf: the chip is tossed, the card fades where it is.
    const drop = async (poster: BinTarget) => {
      const saved = now.current;
      const ids = saved.result?.capture.recordIds ?? [];
      const leave = () => dismiss(card.key, latest.current);
      if (reduced) {
        washRows(ids);
        return launch({ kind: "fade" }, null, leave);
      }
      const at = await measureInWindow(self.current);
      if (gone) return;
      const aim = poster.aim ?? poster.rect;
      const { width, height } = Dimensions.get("window");
      const mid = aim && { x: aim.x + aim.width / 2, y: aim.y + aim.height / 2 };
      // The poster is out of sight (the shelf didn't reach it): it flies as anywhere else.
      if (!at || !aim || !mid || mid.x < 0 || mid.x > width || mid.y < 0 || mid.y > height) return fly();
      tossChip({
        key: card.key,
        title: chipTitle(saved),
        from: { x: at.x + WORDS_AT.x, y: at.y + WORDS_AT.y, width: 0, height: 0 },
        to: aim,
        onLand: () => {
          bounce(poster.pulse);
          washRows(ids);
        },
      });
      launch({ kind: "drop" }, null, leave);
    };
    const moveOn = async () => {
      // Spoken on Notifications: it stays there. The card fades where it is and a toast names where it went (a change
      // says "Changed" itself, CaptureEndings).
      if (staying.current) {
        if (!changesEntry(now.current)) say(cardStatus(now.current));
        return launch({ kind: "fade" }, null, () => dismiss(card.key, latest.current));
      }
      const poster = shelfPoster(slug);
      if (poster) return drop(poster);
      if (!homeListsApp(slug)) return fly();
      const landing = useLanding.getState();
      landing.set(card.key);
      const row = await landingRow(card.key);
      const [to, at] = await Promise.all([measureInWindow(row), measureInWindow(self.current)]);
      if (gone) return;
      const { height } = Dimensions.get("window");
      // The row is drawn and in sight (not under the dock), and Home still lists the app: set down there.
      if (to && at && to.y + to.height < height - at.height / 2 && homeListsApp(slug)) {
        if (reduced) return landing.show(card.key);
        setDown(at, to);
        setTimeout(() => useLanding.getState().show(card.key), ROW_SHOWS_MS);
        return;
      }
      landing.clear(card.key);
      fly();
    };
    const timer = setTimeout(() => void moveOn(), FILED_REST_MS);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [filed, finished, slug, reduced, card.key, launch, latest, setDown, say]);

  // What the card says, read as one element. The Dismiss button stays its own element beside it: inside an
  // `accessible` view VoiceOver never reaches a child control.
  const late = card.late && (filed || failed) ? LATE_NOTE : null;
  const limited = card.waiting === "limited" && card.error ? card.error : null;
  const kept = card.waiting ? WAITING_NOTE : null;
  // What was said leads, as it was said; until it is heard, what it is.
  const said = card.heard.trim() || title || (card.kind === "voice" ? "Recording" : "Entry");
  const heard = !!card.heard.trim() || !!title;

  return (
    <Animated.View
      ref={self}
      collapsable={false}
      style={[styles.card, { backgroundColor: look.bg, boxShadow: cardShadow(look.edge) }, flying, settingDown]}
      testID={`job-card-${card.key}`}
    >
      <View
        style={styles.body}
        accessible
        accessibilityRole="summary"
        accessibilityLabel={cardLabel(card, title, status)}
        accessibilityLiveRegion="polite"
        testID={`job-card-body-${card.key}`}
      >
        <View style={styles.top}>
          <Text numberOfLines={1} style={[styles.said, { color: heard ? look.ink : look.ink3 }]}>
            {said}
          </Text>
          {bar ? <Percent progress={progress} look={look} done={finished} /> : null}
        </View>
        {bar ? (
          <ProgressWave progress={progress} stage={stage} done={finished} look={look} reduced={reduced} />
        ) : (
          <>
            <View style={styles.status}>
              {endLook ? (
                <Icon name={endLook.icon} size={16} tone={endLook.tone} strokeWidth={2} />
              ) : (
                <ActivityIndicator size="small" color={ink.ink3} style={styles.spinner} />
              )}
              <Text
                variant="caption"
                tone={endLook?.words ?? "ink2"}
                numberOfLines={ending === "refused" ? 2 : 1}
                style={styles.flex}
              >
                {status}
              </Text>
            </View>
            {reason ? <Text variant="caption">{reason}</Text> : null}
            {limited ? <Text variant="caption">{limited}</Text> : null}
            {kept ? (
              <Text variant="caption" tone="ink3">
                {kept}
              </Text>
            ) : null}
          </>
        )}
        {late ? (
          <Text variant="caption" tone="ink3">
            {late}
          </Text>
        ) : null}
      </View>
      {failed || card.waiting ? (
        <PressableScale
          onPress={() => dismiss(card.key, onDismiss)}
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
          testID={`job-card-dismiss-${card.key}`}
          style={styles.dismiss}
        >
          <Icon name="close" size={14} tone="ink3" strokeWidth={2} />
        </PressableScale>
      ) : null}
    </Animated.View>
  );
});

/** The card's lift, and its hairline edge drawn as a spread (`.mic-job`: `0 0 0 .5px var(--cj-edge)`). */
const cardShadow = (edge: string) => `${CAPTURE_CARD_SHADOW}, 0 0 0 0.5px ${edge}`;

const styles = StyleSheet.create({
  // `.mic-job`: at most 360 wide, 12 in from the screen's sides at least.
  stack: { width: "100%", maxWidth: 360, alignSelf: "center", gap: SPACE.sm },
  // `.mic-job` (round 68): 16 at the top and sides, 12 at the foot, on the 4 pt grid; radius 24.
  card: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACE.sm,
    paddingTop: 16,
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderRadius: 24,
    borderCurve: "continuous",
  },
  body: { flex: 1, minWidth: 0, gap: SPACE.xs },
  // `.cj-top`: what was said, and the percentage on its right, on one baseline.
  top: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 12 },
  // `.cj-said` (round 69): regular, as the live words above the mic are.
  said: { flex: 1, minWidth: 0, fontFamily: FONTS.regular, fontSize: 17, lineHeight: 22 },
  status: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  spinner: { width: 16, height: 16, transform: [{ scale: 0.75 }] },
  flex: { flex: 1 },
  clip: { overflow: "hidden" },
  dismiss: { width: 28, height: 28, alignItems: "center", justifyContent: "center", marginRight: -SPACE.xs },
  // The refused card's Upgrade: brand words 8 under its line, in a box 44 tall to the finger that takes no more room.
  upgrade: { alignSelf: "flex-start", minHeight: 44, justifyContent: "center", marginTop: -8, marginBottom: -12 },
  upgradeWords: { fontFamily: FONTS.semibold, fontSize: 15, lineHeight: 20 },
});
