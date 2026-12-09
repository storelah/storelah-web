// The first open's guide, as it runs (board v127 rounds 94-96, poc.html onbGo, onbTick, onbNext, onbEnd): which step is
// up, the one example row it put on Home (Lunch), and the words its mic "hears". All of it lives here, on the phone, and
// goes when the guide ends (Skip, Not now, Back to Home, a tap that ends it, leaving the app): nothing is written
// anywhere, so Home afterwards is exactly as it was (example only, the founder's decision).
//
// Its time comes from the clock it was started with (`startTour({ clock })`, the phone's by default), so a test's clock
// stamps Lunch as the app would.
import { create } from "zustand";

import { localToday } from "@storelah/shared/format";

import { useDockTargetStore } from "@/store/dock-target";
import { openRows } from "@/store/row-in";

import {
  exampleRow,
  guideAfter,
  guideCardNext,
  isExampleId,
  TOUR_FIX,
  TOUR_SAY,
  wordsAt,
  type ExampleRow,
  type GuideStep,
  type GuideWorld,
} from "./script";

/** A new word of what the mic "hears" every so often while it listens, as live speech-to-text would show it. */
export const WORD_MS = 320;
/** After the guide ends, a tap reaches nothing this long (board onbMute), so a double tap can't open what's underneath. */
export const MUTE_MS = 450;
/** A card step moves on once for one quick double tap (board onbNext's 350). */
export const CARD_NEXT_MS = 350;

type Tour = {
  on: boolean;
  /** The step whose bubble is up; null while it waits to move on (board onbGo's `wait`). */
  step: GuideStep | null;
  /** The step it is moving to (or on). */
  next: GuideStep | null;
  /** The example row on Home now (Lunch), once it is said. */
  rows: readonly ExampleRow[];
  /** What the listening UI's words line shows ("" for its placeholder). */
  words: string;
  /** When it started (ms, by its clock). */
  startedAt: number;
  /** The record whose preview is open now (RowDrawer's guide layer says so), or null. */
  preview: string | null;
  /** Until when a tap reaches nothing (ms, by its clock), after it ended. */
  mutedUntil: number;
};

const OFF: Omit<Tour, "mutedUntil"> = {
  on: false,
  step: null,
  next: null,
  rows: [],
  words: "",
  startedAt: 0,
  preview: null,
};

export const useTour = create<Tour>()(() => ({ ...OFF, mutedUntil: 0 }));

let clock: () => number = Date.now;
/** The guide's own time (ms): the clock it was started with. */
export const tourNow = (): number => clock();

let typing: ReturnType<typeof setInterval> | null = null;
function stopTyping() {
  if (typing) clearInterval(typing);
  typing = null;
}
let waiting: ReturnType<typeof setTimeout> | null = null;
function stopWaiting() {
  if (waiting) clearTimeout(waiting);
  waiting = null;
}
let nextAt = 0;

/** Starts the guide at its first step, "Hold the mic and say", on `clock` (the phone's by default). */
export function startTour({ clock: given = Date.now }: { clock?: () => number } = {}): void {
  stopTyping();
  stopWaiting();
  clock = given;
  nextAt = 0;
  useTour.setState({ ...OFF, on: true, step: "talk", next: "talk", startedAt: clock() });
}

/** On to step `to`, its bubble after `wait` ms (board onbGo); meanwhile no step is up. */
export function goTo(to: GuideStep, wait = 0): void {
  stopWaiting();
  if (!useTour.getState().on) return;
  if (wait <= 0) {
    useTour.setState({ step: to, next: to });
    return;
  }
  useTour.setState({ step: null, next: to });
  waiting = setTimeout(() => {
    waiting = null;
    if (useTour.getState().on) useTour.setState({ step: to });
  }, wait);
}

/** One check of the app (board onbTick): the step moves on once its action is done. Under Reduce Motion, at once. */
export function tick(world: GuideWorld, reduced = false): void {
  const s = useTour.getState();
  if (!s.on || waiting) return;
  const move = guideAfter(s.step, world);
  if (move) goTo(move.to, reduced ? 0 : move.wait);
}

/** A card step's Next, or a tap anywhere: the next card, then Go back; once for a quick double tap. */
export function cardNext(): void {
  const s = useTour.getState();
  const to = guideCardNext(s.step);
  if (!s.on || !to || clock() < nextAt) return;
  nextAt = clock() + CARD_NEXT_MS;
  goTo(to);
}

/**
 * The guide ends: its row and words go, nothing is kept. Ended by the person (not by leaving the app), a tap reaches
 * nothing for MUTE_MS after.
 */
export function endTour(muted = true): void {
  stopTyping();
  stopWaiting();
  useTour.setState({ ...OFF, mutedUntil: muted ? clock() + MUTE_MS : 0 });
}

/** Lunch's preview opened (`id`) or closed (null), as RowDrawer's guide layer reports it. */
export function setPreview(id: string | null): void {
  if (useTour.getState().preview !== id) useTour.setState({ preview: id });
}

/** Lunch's id, once it is on Home. */
export const lunchId = (rows: readonly ExampleRow[]): string | null => rows[0]?.row.id ?? null;

/**
 * The guide's mic opened: the words of what it plays come one at a time. On "Hold the mic and say" it says "Lunch 12";
 * from Lunch's preview, Edit by voice says "Make it 15". Any other go says nothing.
 */
export function listen(): void {
  const s = useTour.getState();
  stopTyping();
  if (!s.on) return;
  const aimed = useDockTargetStore.getState().changing;
  const id = lunchId(s.rows);
  const heard =
    aimed && isExampleId(aimed) && aimed === id ? TOUR_FIX.heard : s.next === "talk" && !id ? TOUR_SAY.heard : "";
  if (!heard) return;
  let words = 1;
  useTour.setState({ words: wordsAt(heard, words) });
  typing = setInterval(() => {
    words += 1;
    useTour.setState({ words: wordsAt(heard, words) });
    if (words >= heard.split(" ").length) stopTyping();
  }, WORD_MS);
}

/**
 * The guide's mic closed: sent, "Lunch 12" lands in Expenses (it leads Recently added), or Lunch's change is made (RM
 * 15). Thrown away, nothing happens.
 */
export function heard(send: boolean, recordId: string | null): void {
  stopTyping();
  const s = useTour.getState();
  if (!s.on) return;
  useTour.setState({ words: "" });
  if (!send) return;
  const id = lunchId(s.rows);
  if (recordId) {
    if (recordId !== id) return;
    useTour.setState({
      rows: s.rows.map((r) =>
        r.row.id === id ? { ...r, row: { ...r.row, data: { ...r.row.data, amount: TOUR_FIX.amount } } } : r,
      ),
    });
    // Round 94: no colour on its row; its preview rolls what changed (Tour.tsx markChange).
    return;
  }
  if (id || s.next !== "talk") return;
  // A second after it started at the earliest, so it leads Recently added whatever the clock says.
  const row = exampleRow(1, localToday(), Math.max(clock(), s.startedAt + 1000));
  useTour.setState({ rows: [row] });
  openRows([row.row.id]);
}

/** The ring's Undo of Lunch's change: it says RM 12 again. */
export function undoFix(): void {
  const s = useTour.getState();
  const id = lunchId(s.rows);
  if (!s.on || !id) return;
  useTour.setState({
    rows: s.rows.map((r) =>
      r.row.id === id ? { ...r, row: { ...r.row, data: TOUR_SAY.data(String(r.row.data.date)) } } : r,
    ),
  });
}

/** The example row `id`, while the guide has it on Home; else undefined. */
export const useExampleRow = (id: string) =>
  useTour((s) => (s.on ? s.rows.find((r) => r.row.id === id)?.row : undefined));

/** The example rows on Home now (an empty list while the guide is off). */
export const useExampleRows = () => useTour((s) => s.rows);
