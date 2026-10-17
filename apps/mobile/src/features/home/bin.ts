// Home's save moment ("binning"): a capture row that was saved crumples into a paper ball, flies in an arc into its
// app's name in the switcher, and the name lights up blue with a shine passing through it before it settles back.
// This file is the pure half: the steps in order (a reducer, so a stale step from an interrupted run is dropped), where
// the ball goes, and the timings. The drawing is BinFlight.tsx; the row hands off in TodayCard (JobRow).
//
//   idle ─start─▶ crumple ─crumpled(to)─▶ fly ─landed─▶ shine ─done─▶ idle
//                          └─(no target)─▶ toss ─done─▶ idle
//   Reduce Motion: idle ─start─▶ fade ─faded─▶ glow ─done─▶ idle
//
// A new start in any step replaces the run under way (another capture filed); cancel (a recording started) ends it.
import type { WindowRect } from "@/ui/Menu";

/** The paper squashing and folding into a ball, in place. */
export const CRUMPLE_MS = 300;
/** The ball's arc into the app's name. */
export const BIN_FLY_MS = 520;
/** How high the arc rises above the straight line between the two (pt). */
export const BIN_ARC = 72;
/** The ball's size once crumpled, and as it lands (pt). */
export const BALL_SIZE = 28;
export const BALL_LAND_SCALE = 0.45;
/** The name's blue and the shine travelling through it. */
export const SHINE_MS = 1200;
/** No target: the ball drops a little and fades. */
export const TOSS_MS = 260;
/** Reduce Motion: the row fades in place, then the name glows blue and back. */
export const BIN_FADE_MS = 200;
export const GLOW_MS = 700;
/** The ball's landing point is kept this far inside the window, so it never flies off screen. */
export const BIN_EDGE = 24;

export type BinPhase = "idle" | "crumple" | "fly" | "toss" | "shine" | "fade" | "glow";

/** What was saved: its key (the capture's), the app it went to, the row's words and where the row sat. */
export type BinStart = {
  key: string;
  slug: string | null;
  title: string;
  /** The row's box in the overlay's coordinates. */
  from: WindowRect;
  reduced: boolean;
};

export type BinState =
  | { phase: "idle" }
  | {
      phase: Exclude<BinPhase, "idle">;
      key: string;
      slug: string | null;
      title: string;
      from: WindowRect;
      /** The ball's move from the row's centre to the name's centre, once aimed. */
      dx: number;
      dy: number;
    };

export type BinEvent =
  | { type: "start"; run: BinStart }
  /** The paper is a ball; `to` is the name's box (overlay coordinates), null when the switcher does not show it. */
  | { type: "crumpled"; key: string; to: WindowRect | null; bounds: { width: number; height: number } }
  /** The phase under way finished (its animation's end). */
  | { type: "done"; key: string }
  | { type: "cancel" };

export const BIN_IDLE: BinState = { phase: "idle" };

/** Where the ball goes: from the row's centre to the name's, with the landing point kept inside `bounds`. */
export function aimBin(from: WindowRect, to: WindowRect, bounds: { width: number; height: number }) {
  const clamp = (v: number, max: number) => Math.min(Math.max(v, BIN_EDGE), Math.max(BIN_EDGE, max - BIN_EDGE));
  return {
    dx: clamp(to.x + to.width / 2, bounds.width) - (from.x + from.width / 2),
    dy: clamp(to.y + to.height / 2, bounds.height) - (from.y + from.height / 2),
  };
}

/** The next step of the save moment. Events for a run that has been replaced (another key) change nothing. */
export function binReducer(state: BinState, event: BinEvent): BinState {
  if (event.type === "cancel") return BIN_IDLE;
  if (event.type === "start") {
    const { key, slug, title, from, reduced } = event.run;
    return { phase: reduced ? "fade" : "crumple", key, slug, title, from, dx: 0, dy: 0 };
  }
  if (state.phase === "idle" || state.key !== event.key) return state;
  if (event.type === "crumpled") {
    if (state.phase !== "crumple") return state;
    if (!event.to) return { ...state, phase: "toss" };
    return { ...state, phase: "fly", ...aimBin(state.from, event.to, event.bounds) };
  }
  switch (state.phase) {
    case "fly":
      return { ...state, phase: "shine" };
    case "fade":
      return state.slug ? { ...state, phase: "glow" } : BIN_IDLE;
    case "crumple":
      return state;
    default:
      return BIN_IDLE;
  }
}

/** Which app's name is lit, and how: the shine after a landing, the glow under Reduce Motion, else none. */
export function litName(state: BinState): { slug: string; kind: "shine" | "glow" } | null {
  if (state.phase === "shine" && state.slug) return { slug: state.slug, kind: "shine" };
  if (state.phase === "glow" && state.slug) return { slug: state.slug, kind: "glow" };
  return null;
}

/**
 * The ball's place along its flight at `t` (0..1): across on an even in-out, down on a straight line, lifted by an arc
 * that peaks halfway. A worklet, run every frame on the UI thread.
 */
export function binPath(t: number, dx: number, dy: number): { x: number; y: number } {
  "worklet";
  const across = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  return { x: dx * across, y: dy * t - BIN_ARC * Math.sin(Math.PI * t) };
}
