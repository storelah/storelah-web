// Sign in's picture in motion (Templates board v127 round 96, `R96_LOOP`, `R96_CALM` and `r96At`): one calm 9.6 s loop.
// The question rises in, the food lights and stays lit while each day's food part lifts a few points and settles back
// onto its bar, the answer comes, then the reminder lands and its bell swings once (a damped swing, about 1.6 a
// second); all hold, then settle out together. Times are ms into the loop. No three.js here: the cards (RN views) and
// the 3D scene both read it, and tests import it alone.

/** The loop, in ms. */
export const WEEK_LOOP = 9600;
/** The composed moment: every card shown, the food lit, the bell still. The loop starts here; Reduce Motion holds it. */
export const WEEK_CALM = 6000;
/** The still drawing gives way to the first drawn frame over this long (`.r96-gl` opacity transition). */
export const WEEK_FADE_MS = 450;

/** How far along the loop each part is, 0 to 1 (`swing` in degrees). */
export type WeekMoment = { q: number; lit: number; lift: number; a: number; n: number; swing: number };

function ease(x: number) {
  "worklet";
  return 1 - (1 - x) ** 3;
}

function smooth(x: number) {
  "worklet";
  return x * x * (3 - 2 * x);
}

/** 0 before `a`, 1 after `a + d`, linear between. */
function seg(t: number, a: number, d: number) {
  "worklet";
  return Math.min(1, Math.max(0, (t - a) / d));
}

/** The loop at `t` ms (`r96At`). */
export function weekAt(t: number): WeekMoment {
  "worklet";
  const out = 1 - smooth(seg(t, 8900, 550));
  const s = t - 3300;
  return {
    q: ease(seg(t, 300, 500)) * out,
    lit: smooth(seg(t, 1200, 900)) * out,
    lift: seg(t, 1200, 1300),
    a: ease(seg(t, 2000, 500)) * out,
    n: ease(seg(t, 2900, 550)) * out,
    swing: s > 0 && s < 2600 ? 18 * Math.exp(-s / 560) * Math.sin((s / 1000) * Math.PI * 2 * 1.6) : 0,
  };
}

/**
 * A card at `v` of the way in (`r96Paint`'s `set`): faded, `dy` points off its place and 3 % smaller at 0; itself at 1.
 * The question and the answer rise 10 into place; the reminder drops 16 into place.
 */
export function cardAt(v: number, dy: number) {
  "worklet";
  return {
    opacity: v,
    transform: [{ translateY: (1 - v) * dy }, { scale: 0.97 + 0.03 * v }],
  };
}
