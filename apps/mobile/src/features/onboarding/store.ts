// The first-open tour's state (round 93, board v120 `onb.js`): which beat is up, the example rows it has put on Home, and
// the words its mic "hears". All of it lives here, on the phone, and goes when the tour ends (Skip, Later, Connect,
// leaving the app): nothing is written anywhere, so Home afterwards is exactly as it was.
import { create } from "zustand";

import { localToday } from "@storelah/shared/format";

import { useDockTargetStore } from "@/store/dock-target";
import { openRows } from "@/store/row-in";

import {
  addedAt,
  exampleRow,
  isExampleId,
  nextLine,
  STEP,
  TOUR_FIX,
  TOUR_SAY,
  TOUR_STEPS,
  wordsAt,
  type ExampleRow,
} from "./script";

/** A new word of what the mic "hears" every so often while it listens, as live speech-to-text would show it. */
export const WORD_MS = 320;

type Tour = {
  on: boolean;
  step: number;
  /** The example rows on Home now, oldest first. */
  rows: readonly ExampleRow[];
  /** What the listening UI's words line shows ("" for its placeholder). */
  words: string;
  /** When it started (ms): the example rows are added just after it, in order. */
  startedAt: number;
  /** How many example rows it has made (each one's number). */
  made: number;
  /** Which of TOUR_SAY's lines beat 1's mic says (tourLines: To-do's alone while Expenses waits to be set up). */
  lines: readonly number[];
};

const OFF: Tour = { on: false, step: 0, rows: [], words: "", startedAt: 0, made: 0, lines: [] };

export const useTour = create<Tour>()(() => OFF);

let typing: ReturnType<typeof setInterval> | null = null;
function stopTyping() {
  if (typing) clearInterval(typing);
  typing = null;
}

/** Adds TOUR_SAY's line `i` as an example row, opening into place as a new row does when it shows. */
function say(i: number) {
  const s = useTour.getState();
  const made = s.made + 1;
  const row = exampleRow(made, TOUR_SAY[i], localToday(), addedAt(made, s.startedAt, Date.now()), i);
  useTour.setState({ rows: [...s.rows, row], made });
  openRows([row.row.id]);
}

/** Starts the tour over the real Home at its first beat, its mic saying `lines` (tourLines of Home's apps). */
export function startTour({ lines, now = Date.now() }: { lines: readonly number[]; now?: number }): void {
  stopTyping();
  useTour.setState({ ...OFF, on: true, startedAt: now, lines });
}

/** Continue: on to the next beat, setting it up. Before its lines were all said, what wasn't is saved all the same. */
export function nextBeat(): void {
  const s = useTour.getState();
  if (!s.on || s.step >= TOUR_STEPS.length - 1) return;
  if (s.step === STEP.mic)
    for (let i = nextLine(s.rows, s.lines); i != null; i = nextLine(useTour.getState().rows, s.lines)) say(i);
  const step = s.step + 1;
  if (step === STEP.fix) {
    // Beat 3's row came out wrong (6 am): it leads Recently added, opening into place as a new row does.
    const now = useTour.getState();
    const made = now.made + 1;
    const row = exampleRow(made, TOUR_FIX, localToday(), addedAt(made, now.startedAt, Date.now()));
    useTour.setState({ rows: [...now.rows, row], made });
    openRows([row.row.id]);
  }
  useTour.setState({ step });
}

/** The tour ends (Skip, Later, Connect, leaving the app): its rows and words go, nothing is kept. */
export function endTour(): void {
  stopTyping();
  useTour.setState(OFF);
}

/** The id of beat 3's row, once it is on Home. */
export const fixRowId = (rows: readonly ExampleRow[]): string | null =>
  rows.find((r) => r.said == null)?.row.id ?? null;

/**
 * The tour's mic opened: the words of the line it plays come one at a time. Beat 1 says the next line not yet saved;
 * a preview's Edit aimed at beat 3's row says the fix. Any other go says nothing.
 */
export function listen(): void {
  const s = useTour.getState();
  stopTyping();
  if (!s.on) return;
  const aimed = useDockTargetStore.getState().changing;
  const line = s.step === STEP.mic ? nextLine(s.rows, s.lines) : null;
  const heard =
    aimed && isExampleId(aimed) && aimed === fixRowId(s.rows)
      ? TOUR_FIX.heard
      : line != null
        ? TOUR_SAY[line].heard
        : "";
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
 * The tour's mic closed: sent, beat 1's line lands in its app (its row leads Recently added), or beat 3's fix is made
 * (the row's time becomes 6 pm). Thrown away, nothing happens.
 */
export function heard(send: boolean, recordId: string | null): void {
  stopTyping();
  const s = useTour.getState();
  if (!s.on) return;
  useTour.setState({ words: "" });
  if (!send) return;
  if (recordId) {
    if (recordId !== fixRowId(s.rows)) return;
    useTour.setState({
      rows: s.rows.map((r) =>
        r.row.id === recordId ? { ...r, row: { ...r.row, data: { ...r.row.data, ...TOUR_FIX.fixed } } } : r,
      ),
    });
    // Round 94: no colour on its row; its preview rolls what changed (Tour.tsx markChange).
    return;
  }
  const line = s.step === STEP.mic ? nextLine(s.rows, s.lines) : null;
  if (line != null) say(line);
}

/** The ring's Undo of beat 3's fix: the row says 6 am again. */
export function undoFix(): void {
  const s = useTour.getState();
  const id = fixRowId(s.rows);
  if (!s.on || !id) return;
  useTour.setState({
    rows: s.rows.map((r) =>
      r.row.id === id ? { ...r, row: { ...r.row, data: TOUR_FIX.data(String(r.row.data.date)) } } : r,
    ),
  });
}

/** The example row `id`, while the tour has it on Home; else undefined. */
export const useExampleRow = (id: string) =>
  useTour((s) => (s.on ? s.rows.find((r) => r.row.id === id)?.row : undefined));

/** The example rows on Home now (an empty list while the tour is off). */
export const useExampleRows = () => useTour((s) => s.rows);
