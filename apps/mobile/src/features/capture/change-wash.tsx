// The values a spoken change just moved (round 76): the entry's preview, redrawn in place or opened on it, washes only
// those, once, with the wash a new row gets (board `.spot`: the look's colour at 18%, held, then faded; RecentlyAdded's
// RowWash). Which ones: the preview's words now against its words with the values from before the change, slot by slot
// (the title, the amount, each line and badge by its label), so a value shown nowhere washes nothing.
import { useEffect, useState, type ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { create } from "zustand";

import { mixHex } from "@storelah/shared/theme/chart";

import type { RowViewModel } from "@/features/record/preview";
import { useInk, useLook } from "@/ui/tokens";

/**
 * The wash itself, as a new row's (`.spot`; features/home/RecentlyAdded.tsx WASH, which this mirrors: importing it from
 * there would loop through the drawers that preview imports): the look's colour at 18%, held for 40% of 2.1 s, then
 * faded; 1.6 s still under Reduce Motion.
 */
const WASH = { share: 0.18, ms: 2_100, hold: 0.4, reducedMs: 1_600 } as const;

/** How long after a change its preview still washes what it moved when it first shows (as recent-wash.ts). */
export const CHANGE_WASH_WINDOW_MS = 10_000;

/** A change that just landed: its entry, its values before, and when. */
export type ChangeMark = { recordId: string; before: Readonly<Record<string, unknown>>; at: number };

export const useChangeWash = create<{ mark: ChangeMark | null; set: (mark: ChangeMark | null) => void }>()((set) => ({
  mark: null,
  set: (mark) => set({ mark }),
}));

/** Marks a change of `recordId` that just landed, with its values before. */
export const markChange = (recordId: string, before: Readonly<Record<string, unknown>>, at = Date.now()) =>
  useChangeWash.getState().set({ recordId, before, at });

/** The change mark of `recordId` while it is still to be washed; else null. */
export function useChangeMark(recordId: string): ChangeMark | null {
  return useChangeWash((s) =>
    s.mark?.recordId === recordId && Date.now() - s.mark.at <= CHANGE_WASH_WINDOW_MS ? s.mark : null,
  );
}

/** A preview's slots by key: "title", "amount", and each line's, badge's and folded line's label. */
function slotsOf(model: RowViewModel): Map<string, string> {
  const slots = new Map<string, string>([
    ["title", model.title],
    ["amount", model.amount],
  ]);
  for (const line of model.rows) slots.set(`row:${line.label}`, line.text);
  for (const line of model.badges) slots.set(`badge:${line.label}`, line.text);
  for (const line of model.more) slots.set(`more:${line.label}`, line.text);
  return slots;
}

/** The slots whose words differ between the preview now and as it read before the change ("Show more"'s times aside). */
export function changedSlots(now: RowViewModel, then: RowViewModel): ReadonlySet<string> {
  const before = slotsOf(then);
  const out = new Set<string>();
  for (const [key, text] of slotsOf(now))
    if (!key.startsWith("more:") && text && before.get(key) !== text) out.add(key);
  return out;
}

/** What a preview washes: its changed slots and the mark's time (a later change of the same entry washes again). */
export type PreviewWash = { slots: ReadonlySet<string>; at: number };

/** The preview's wash for `mark`: its words now against `then`, the preview drawn with the values from before. */
export function previewWash(
  mark: ChangeMark,
  now: RowViewModel,
  then: (before: Readonly<Record<string, unknown>>) => RowViewModel,
): PreviewWash {
  return { slots: changedSlots(now, then(mark.before)), at: mark.at };
}

/**
 * The wash behind one slot's words while a change that moved them lands, played once per mark (board `.spot`: under
 * the words, over their own background): the look's colour at 18%, held for 40% of 2.1 s, then faded; 1.6 s still under
 * Reduce Motion. Drawn first inside the slot's own box (a badge), filling it; `bleed` reaches past a box with no
 * background of its own (the amount).
 */
export function WashFill({
  wash,
  slot,
  radius = 8,
  bleed = false,
}: {
  wash?: PreviewWash;
  slot: string;
  radius?: number;
  bleed?: boolean;
}) {
  const [played, setPlayed] = useState<number | null>(null);
  if (!wash?.slots.has(slot) || wash.at === played) return null;
  const at = wash.at;
  return (
    <WashLayer
      key={at}
      at={at}
      radius={radius}
      bleed={bleed}
      onDone={() => setPlayed(at)}
      testID={`preview-wash-${slot}`}
    />
  );
}

/** A slot with no box of its own (the amount): its words in one, the wash reaching a little past them. */
export function Washed({
  wash,
  slot,
  style,
  children,
}: {
  wash?: PreviewWash;
  slot: string;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  return (
    <View style={style}>
      <WashFill wash={wash} slot={slot} bleed />
      {children}
    </View>
  );
}

function WashLayer({
  at,
  radius,
  bleed,
  onDone,
  testID,
}: {
  at: number;
  radius: number;
  bleed: boolean;
  onDone: () => void;
  testID: string;
}) {
  const reduced = useReducedMotion();
  const look = useLook();
  const ink = useInk();
  const shown = useSharedValue(1);
  useEffect(() => {
    shown.set(1);
    if (reduced) {
      const timer = setTimeout(onDone, WASH.reducedMs);
      return () => clearTimeout(timer);
    }
    shown.set(
      withDelay(
        WASH.ms * WASH.hold,
        withTiming(0, { duration: WASH.ms * (1 - WASH.hold), easing: Easing.out(Easing.quad) }, (finished) => {
          "worklet";
          if (finished) scheduleOnRN(onDone);
        }),
      ),
    );
    // Once per mark.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, reduced]);
  const style = useAnimatedStyle(() => ({ opacity: shown.get() }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        bleed ? styles.bleed : StyleSheet.absoluteFill,
        { borderRadius: radius, backgroundColor: mixHex(look.accent, ink.bg, WASH.share) },
        style,
      ]}
      testID={testID}
    />
  );
}

const styles = StyleSheet.create({
  // `.spot` on words with no box of their own: a little past them (`margin: -2px -6px; padding: 2px 6px`).
  bleed: { position: "absolute", top: -2, bottom: -2, left: -6, right: -6 },
});
