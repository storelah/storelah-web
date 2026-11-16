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
// A card waiting to be sent says why (no connection, signed out), and a card that ended without a save reads as its
// Notifications row does (unsavedOf), in place of the bar: amber when it waits on the person ("Choose where to save",
// "Add details"), quiet when they discarded it, red only when it failed. It stays FAILED_STAY_MS and can be dismissed
// sooner (informational only: one waiting on the person is finished in Notifications, so nothing on it needs an action
// now).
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

import { haptic } from "@/ui/haptics";
import { Icon, type IconName } from "@/ui/Icon";
import { EASE_OUT, KEEP_UNDER_REDUCE_MOTION } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { CAPTURE_CARD, CAPTURE_CARD_SHADOW, COLORS, FONTS, SPACE, useSchemed, type Tone } from "@/ui/tokens";
import { sheetToCome, useHeldSheetStore } from "@/features/capture/held/sheet-store";
import { heldSaveLine, useHeldSaves } from "@/features/capture/held/saves";
import { binTarget, remeasureBinTarget } from "@/store/bin-targets";
import { FAILED_STAY_MS, FILED_REST_MS } from "@/store/dock";
import { homeListsApp } from "@/store/home";
import { landingRow, useLanding } from "@/store/landing";
import type { WindowRect } from "@/ui/Menu";

import { Percent, ProgressWave, usePacedProgress } from "./CaptureProgress";
import { planFly, useFlight } from "./fly";
import { FINISH_MS, forgetPace, savedAt, showsBar } from "./progress";
import type { CaptureCard } from "./queue";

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
    // Only once saved: the table it is in.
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
};

export function JobCardStack({ cards, onDismiss }: Props) {
  const reduced = useReducedMotion();
  if (cards.length === 0) return null;
  const shown = cards.slice(-MAX_VISIBLE_CARDS);
  return (
    <View pointerEvents="box-none" style={styles.stack} testID="job-card-stack">
      {shown.map((card) => (
        <Animated.View
          key={card.key}
          entering={CARD_IN}
          exiting={CARD_OUT}
          layout={reduced ? undefined : LinearTransition.duration(ENTER_MS).easing(EASE_OUT)}
        >
          <JobCard card={card} onDismiss={onDismiss} reduced={reduced} />
        </Animated.View>
      ))}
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

/** The app a card's entry went to: the saved table's app, or (routed, still being filled in) the step's. */
export function cardAppSlug(card: CaptureCard): string | null {
  return card.result?.collection?.appSlug ?? card.stageDetail?.appSlug ?? null;
}

type JobCardProps = { card: CaptureCard; onDismiss: (key: string) => void; reduced: boolean };

/** The longest a measurement is waited for: past it the view counts as not on screen. */
const MEASURE_WAIT_MS = 120;

/** A view's box in window coordinates; null when it is not laid out (or gone), or gives no answer in time. */
function measure(view: View | null): Promise<WindowRect | null> {
  return new Promise((resolve) => {
    if (!view) return resolve(null);
    const timer = setTimeout(() => resolve(null), MEASURE_WAIT_MS);
    view.measureInWindow((x, y, width, height) => {
      clearTimeout(timer);
      resolve(width > 0 && height > 0 ? { x, y, width, height } : null);
    });
  });
}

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

const JobCard = memo(function JobCard({ card, onDismiss, reduced }: JobCardProps) {
  const look = useSchemed(CAPTURE_CARD);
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

  // Saved and green: rest so it can be read, then move on. On Home with this app's list in view it is set down in the
  // list and becomes its saved row; else it flies into its app (or lifts away when the app is not on screen). Both ends
  // are measured as it turns green, so it starts on time from where the card and its app really are.
  useEffect(() => {
    if (!filed || !finished) return;
    self.current?.measureInWindow((x, y, width, height) => {
      from.current = width > 0 && height > 0 ? { x, y, width, height } : null;
    });
    if (slug) remeasureBinTarget(slug);
    let gone = false;
    const fly = () => {
      const target = binTarget(slug);
      const plan = planFly({ reduced, from: from.current, to: target?.rect ?? null, window: Dimensions.get("window") });
      launch(plan, target?.pulse ?? null, () => dismiss(card.key, latest.current));
    };
    const moveOn = async () => {
      if (!homeListsApp(slug)) return fly();
      const landing = useLanding.getState();
      landing.set(card.key);
      const row = await landingRow(card.key);
      const [to, at] = await Promise.all([measure(row), measure(self.current)]);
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
  }, [filed, finished, slug, reduced, card.key, launch, latest, setDown]);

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
                <ActivityIndicator size="small" color={COLORS.ink3} style={styles.spinner} />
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
  // `.mic-job`: 16 18 14, radius 26.
  card: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACE.sm,
    paddingTop: 16,
    paddingHorizontal: 18,
    paddingBottom: 14,
    borderRadius: 26,
    borderCurve: "continuous",
  },
  body: { flex: 1, minWidth: 0, gap: SPACE.xs },
  // `.cj-top`: what was said, and the percentage on its right.
  top: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 12 },
  said: { flex: 1, minWidth: 0, fontFamily: FONTS.semibold, fontSize: 17, lineHeight: 22 },
  status: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  spinner: { width: 16, height: 16, transform: [{ scale: 0.75 }] },
  flex: { flex: 1 },
  clip: { overflow: "hidden" },
  dismiss: { width: 28, height: 28, alignItems: "center", justifyContent: "center", marginRight: -SPACE.xs },
});
