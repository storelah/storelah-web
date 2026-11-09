// The capture cards stacked just above the orb (web CaptureDock JobCard): one per capture on its way, naming the step
// the server is really on ("Working out what you said", "Choosing where to save", "Saving to Money"), newest nearest the
// orb. Only a saved card is filed ("Saved to Spending"); it rests long enough for its tick to be read, then flies into its app's card or icon (fly.ts); a
// card that ended without a save reads as its Notifications row does (unsavedOf): amber when it waits on the person
// ("Choose where to save", "Add details"), quiet when they discarded it, red only when it failed. It stays
// FAILED_STAY_MS and can be dismissed sooner (informational only: one waiting on the person is finished in
// Notifications, so nothing on it needs an action now).
import { memo, useEffect, useLayoutEffect, useRef } from "react";
import { AccessibilityInfo, ActivityIndicator, Dimensions, Platform, StyleSheet, View } from "react-native";
import Animated, { FadeIn, FadeOut, LinearTransition, useReducedMotion } from "react-native-reanimated";

import { stepLabel, unsavedOf, type Unsaved } from "@storelah/shared/capture/capture-stage";
import { rowName } from "@storelah/shared/capture/held-places";
import type { FieldDTO } from "@storelah/shared/domain/dto";

import { haptic } from "@/ui/haptics";
import { Icon, type IconName } from "@/ui/Icon";
import { EASE_OUT, KEEP_UNDER_REDUCE_MOTION } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { CARD_SHADOW, COLORS, RADII, SPACE, type Tone } from "@/ui/tokens";
import { sheetToCome, useHeldSheetStore } from "@/features/capture/held/sheet-store";
import { heldSaveLine, useHeldSaves } from "@/features/capture/held/saves";
import { binTarget, remeasureBinTarget } from "@/store/bin-targets";
import { FAILED_STAY_MS, FILED_REST_MS } from "@/store/dock";
import type { WindowRect } from "@/ui/Menu";

import { planFly, useFlight } from "./fly";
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
/** Dismisses a card (here or as a row on Home), forgetting that its outcome was felt. */
export const dismissCard = (key: string, onDismiss: (key: string) => void) => {
  felt.delete(key);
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

const JobCard = memo(function JobCard({ card, onDismiss, reduced }: JobCardProps) {
  const filed = card.state === "filed";
  const failed = card.state === "failed";
  const ending = cardEnding(card);
  // A choice made in the held drawer, saving in the background: "Saving…", then "Saved to Money" or "Couldn't save".
  const save = useHeldSaves((s) => (card.captureId && !filed ? s.saves[card.captureId] : undefined));
  const look = save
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

  // Felt once when it lands (the landing in the app plays none); an ending without a save stays long enough to read,
  // then clears.
  const reason = cardReason(card, status);
  const outcome = reason ? `${status}. ${reason}` : status;
  const latest = useCardOutcome(card, outcome, onDismiss);

  // Filed: rest so the tick can be read, then fly into the app (or lift away when it is not on screen) and leave. Both
  // ends are measured as the tick shows, so the flight starts on time from where the card and its app really are.
  useEffect(() => {
    if (!filed) return;
    self.current?.measureInWindow((x, y, width, height) => {
      from.current = width > 0 && height > 0 ? { x, y, width, height } : null;
    });
    if (slug) remeasureBinTarget(slug);
    const timer = setTimeout(() => {
      const target = binTarget(slug);
      const plan = planFly({ reduced, from: from.current, to: target?.rect ?? null, window: Dimensions.get("window") });
      launch(plan, target?.pulse ?? null, () => dismiss(card.key, latest.current));
    }, FILED_REST_MS);
    return () => clearTimeout(timer);
  }, [filed, slug, reduced, card.key, launch, latest]);

  // What the card says, read as one element. The Dismiss button stays its own element beside it: inside an
  // `accessible` view VoiceOver never reaches a child control.
  const late = card.late && (filed || failed) ? LATE_NOTE : null;
  const limited = card.waiting === "limited" && card.error ? card.error : null;
  const kept = card.waiting ? WAITING_NOTE : null;

  return (
    <Animated.View ref={self} collapsable={false} style={[styles.card, flying]} testID={`job-card-${card.key}`}>
      <View
        style={styles.body}
        accessible
        accessibilityRole="summary"
        accessibilityLabel={cardLabel(card, title, status)}
        accessibilityLiveRegion="polite"
        testID={`job-card-body-${card.key}`}
      >
        {title ? (
          <Text variant="label" numberOfLines={1}>
            {title}
          </Text>
        ) : null}
        <View style={styles.status}>
          {look ? (
            <Icon name={look.icon} size={16} tone={look.tone} strokeWidth={2} />
          ) : (
            <ActivityIndicator size="small" color={COLORS.ink3} style={styles.spinner} />
          )}
          <Text
            variant="caption"
            tone={look?.words ?? "ink2"}
            numberOfLines={ending === "refused" ? 2 : 1}
            style={styles.flex}
          >
            {status}
          </Text>
        </View>
        {reason ? <Text variant="caption">{reason}</Text> : null}
        {late ? (
          <Text variant="caption" tone="ink3">
            {late}
          </Text>
        ) : null}
        {limited ? <Text variant="caption">{limited}</Text> : null}
        {kept ? (
          <Text variant="caption" tone="ink3">
            {kept}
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

const styles = StyleSheet.create({
  stack: { width: "100%", maxWidth: 352, alignSelf: "center", gap: SPACE.sm },
  card: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACE.sm,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.md - SPACE.xs,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.line,
    backgroundColor: COLORS.bg,
    boxShadow: CARD_SHADOW,
  },
  body: { flex: 1, minWidth: 0, gap: SPACE.xs },
  status: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  spinner: { width: 16, height: 16, transform: [{ scale: 0.75 }] },
  flex: { flex: 1 },
  dismiss: { width: 28, height: 28, alignItems: "center", justifyContent: "center", marginRight: -SPACE.xs },
});
