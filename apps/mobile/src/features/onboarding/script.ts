// The first open's guide (board v127, rounds 94-96: `GUIDE` and the onb* functions of poc.html): what each step says,
// what it points at, and when it moves on. Pure, no React and no clock, so it is tested alone.
//
// Its one example row (Lunch) lives only on the phone (./store.ts) and only while it runs: its id carries EXAMPLE_PREFIX,
// so the API client refuses any request about it (lib/api/client.ts) and nothing about it ever reaches the server.
import type { TableRow } from "@storelah/shared/records/component-data";
import { EXPENSES_SLUG } from "@storelah/shared/templates/expenses";

/** Expenses' template (its slug is the older "personal-finance", as `lookOf` keys it) and To-do's. */
export const EXPENSES_TEMPLATE = EXPENSES_SLUG;
export const TODO_TEMPLATE = "todo" as const;

/** Whether the account has Expenses: an app made from its template. */
export const hasExpenses = (apps: readonly { templateSlug?: string | null }[]): boolean =>
  apps.some((a) => a.templateSlug === EXPENSES_TEMPLATE);

/**
 * Whether the guide can start over Home: Lunch lands in Expenses, and the guide opens it, so it waits until Home has
 * Expenses (made by either answer to the "Set up Expenses" popup, which is answered first).
 */
export const tourCanStart = hasExpenses;

/** The steps, in order (board `GUIDE`). */
export const GUIDE_STEPS = [
  "talk",
  "fix",
  "edit",
  "send",
  "close",
  "open",
  "exSpend",
  "exCal",
  "exSal",
  "exDaily",
  "back",
  "ai",
  "ai2",
  "here",
] as const;
export type GuideStep = (typeof GUIDE_STEPS)[number];

/** Where a tap ends the guide: on Home, or where it is. */
export type GuideEnd = "home" | "stay";

/**
 * One step's bubble: its words (`t`), the words to say in quotes (`b`), above its target (`up`), its Overview card (by
 * the card's key), the last bubbles' button (`last`, `btn`), and where a tap outside (`tap`) or inside (`inside`) the
 * cut-out ends it.
 */
export type GuideWords = {
  t: string;
  b?: string;
  up?: true;
  card?: OverviewCard;
  last?: true;
  btn?: string;
  tap?: GuideEnd;
  inside?: GuideEnd;
};

/** Expenses' Overview cards the card steps light, by their key (packages/shared/src/templates/expenses.ts). */
export type OverviewCard = "spending_breakdown" | "calendar" | "salary_breakdown" | "daily_spending";

/** The board's words (poc.html `GUIDE`, rounds 94-96). Never "onboarding", "tour" or "guide". */
export const GUIDE: Record<GuideStep, GuideWords> = {
  talk: { t: "Hold the mic and say", b: "Lunch 12", up: true },
  fix: { t: "Tap Lunch" },
  edit: { t: "Tap Edit and say", b: "Make it 15" },
  send: { t: "Then tap Send" },
  close: { t: "Close it" },
  open: { t: "Tap Expenses" },
  exSpend: { t: "See where your money goes.", card: "spending_breakdown" },
  exCal: { t: "See which days went over your plan.", card: "calendar" },
  exSal: { t: "See how your salary splits into commitments, spending and savings.", card: "salary_breakdown" },
  exDaily: { t: "See how much you can spend each day.", card: "daily_spending" },
  back: { t: "Go back" },
  ai: { t: "Tap your profile to connect Claude or ChatGPT", last: true, btn: "Not now", tap: "home" },
  ai2: { t: "Tap Connected AIs" },
  here: { t: "Connect Claude or ChatGPT here anytime.", last: true, btn: "Back to Home", tap: "stay", inside: "stay" },
};

/** The Overview cards the card steps light (each drawn in a TourSpot "card:<key>"). */
export const GUIDE_CARD_KEYS: readonly string[] = [
  "spending_breakdown",
  "calendar",
  "salary_breakdown",
  "daily_spending",
] satisfies OverviewCard[];
/**
 * A card step scrolls its card's top 16 under the page's bar (board onbScroll); the page's toCard lands a card 8 under
 * it, so the card is brought this much further down.
 */
export const GUIDE_CARD_LIFT = 8;

/** The card steps, top to bottom (board ONB_CARDS), and the steps on Expenses' page (ONB_PAGE). */
export const GUIDE_CARDS: readonly GuideStep[] = ["exSpend", "exCal", "exSal", "exDaily"];
export const GUIDE_PAGE: readonly GuideStep[] = ["open", ...GUIDE_CARDS, "back"];
/** The steps drawn over the row's preview (its own dim steps back for the guide's: board `onb-card`). */
export const GUIDE_PREVIEW: readonly GuideStep[] = ["edit", "send", "close"];

export const isCardStep = (step: GuideStep | null): boolean => !!step && !!GUIDE[step].card;

/**
 * What the guide reads of the app on each check (board onbTick): where the person is, whether Lunch's preview is open,
 * what the dock is doing (and whether it records a change of Lunch), and Lunch's amount once it is said.
 */
export type GuideWorld = {
  /** Home in front with nothing over it; Expenses' page; Settings; Settings › Connected AIs; anywhere else. */
  route: "home" | "app" | "settings" | "connected" | "other";
  preview: boolean;
  phase: "idle" | "recording" | "busy";
  changing: boolean;
  lunch: number | null;
};

/** A move to step `to`, shown after `wait` ms (board onbGo). */
export type GuideMove = { to: GuideStep; wait: number };

/** How long each move waits before its bubble shows (board onbTick): Lunch landing, 12 → 15, a page arriving. */
export const GUIDE_WAIT = { landed: 1100, changed: 900, closed: 250, page: 420 } as const;

/**
 * The step after `step` in `world`, once its action is done (board onbTick), or null while it isn't. A card step moves
 * on only by Next or a tap (guideCardNext); the last bubbles only end.
 */
export function guideAfter(step: GuideStep | null, w: GuideWorld): GuideMove | null {
  switch (step) {
    case "talk":
      return w.lunch != null && w.phase === "idle" ? { to: "fix", wait: GUIDE_WAIT.landed } : null;
    case "fix":
      return w.preview ? { to: "edit", wait: 0 } : null;
    case "edit":
      return w.changing && w.phase === "recording" ? { to: "send", wait: 0 } : null;
    case "send":
      if (w.phase !== "idle") return null;
      if (w.lunch === TOUR_FIX.amount) return { to: "close", wait: GUIDE_WAIT.changed };
      return { to: w.preview ? "edit" : "fix", wait: 0 };
    case "close":
      return w.preview ? null : { to: "open", wait: GUIDE_WAIT.closed };
    case "open":
      return w.route === "app" ? { to: GUIDE_CARDS[0], wait: GUIDE_WAIT.page } : null;
    case "back":
      return w.route === "home" ? { to: "ai", wait: GUIDE_WAIT.page } : null;
    case "ai":
      return w.route === "settings" ? { to: "ai2", wait: GUIDE_WAIT.page } : null;
    case "ai2":
      return w.route === "connected" ? { to: "here", wait: GUIDE_WAIT.page } : null;
    default:
      return null;
  }
}

/** A card step's Next (or a tap anywhere): the next card, then Go back. Null on any other step. */
export function guideCardNext(step: GuideStep | null): GuideStep | null {
  const i = step ? GUIDE_CARDS.indexOf(step) : -1;
  return i < 0 ? null : (GUIDE_CARDS[i + 1] ?? "back");
}

/**
 * Where a tap ends the guide on `step` (board onbL click and onbBlock): Skip and the last bubble's button end it on
 * Home; on the last bubbles, a tap outside the cut-out (or on the bubble) ends it where its `tap` says, one inside it
 * where its `inside` says (the tap does its real action too). Null: the tap ends nothing.
 */
export function guideEnding(step: GuideStep | null, tap: "skip" | "button" | "outside" | "inside"): GuideEnd | null {
  if (tap === "skip") return "home";
  if (!step) return null;
  const g = GUIDE[step];
  if (tap === "button") return g.last ? "home" : null;
  if (tap === "outside") return g.tap ?? null;
  return g.inside ?? null;
}

/** What the mic "hears" (digits, as live speech-to-text writes them), and where it lands: one spend, Lunch RM 12. */
export const TOUR_SAY = {
  heard: "Lunch 12",
  template: EXPENSES_TEMPLATE,
  table: "expenses",
  data: (today: string) => ({ item: "Lunch", amount: 12, category: "food", date: today }),
} as const;

/** Lunch's change by voice from its preview's Edit (board ONB_LUNCH.words, .fixed): it becomes RM 15. */
export const TOUR_FIX = { heard: "Make it 15", amount: 15 } as const;

/** Every example row's id starts so: a request about one is refused on the phone (lib/api/client.ts). */
export const EXAMPLE_PREFIX = "example-";
export const isExampleId = (id: string): boolean => id.startsWith(EXAMPLE_PREFIX);
// A record's path (routes.record) is the only one that names a row; an app or template slug may well start with
// "example-" ("Example budget", a second "Example"), and must still be read.
const EXAMPLE_PATH = new RegExp(`^/api/records/${EXAMPLE_PREFIX}\\d+(?:[/?]|$)`);
/** Whether a request names an example row: in its path (`/api/records/example-…`) or its `ids` (a delete's body). */
export function namesExample(path: string, body?: unknown): boolean {
  if (EXAMPLE_PATH.test(path)) return true;
  if (typeof body !== "string" || !body.includes(EXAMPLE_PREFIX)) return false;
  try {
    const { ids } = JSON.parse(body) as { ids?: unknown };
    return Array.isArray(ids) && ids.some((id) => typeof id === "string" && isExampleId(id));
  } catch {
    return false;
  }
}

/** The example row on the phone: the template and table it shows under, and the row as a table read gives it. */
export type ExampleRow = { template: typeof EXPENSES_TEMPLATE; table: string; row: TableRow };

/** Example row number `n` (1, 2 …), added `addedMs` (ms), with Lunch's values for `today`. */
export function exampleRow(n: number, today: string, addedMs: number): ExampleRow {
  const at = new Date(addedMs).toISOString();
  // Said by voice, as a capture's row is: the person's own, never the app's read-only kind (source "app").
  const row = {
    id: `${EXAMPLE_PREFIX}${n}`,
    seq: 0,
    data: TOUR_SAY.data(today),
    source: "voice",
    createdAt: at,
    updatedAt: at,
  };
  return { template: TOUR_SAY.template, table: TOUR_SAY.table, row };
}

/** The words as they come, one more word each tick: "Lunch", "Lunch 12". */
export const wordsAt = (heard: string, words: number): string => heard.split(" ").slice(0, words).join(" ");

/** A box on the screen (window coordinates). */
export type Box = { x: number; y: number; width: number; height: number };
/** The cut-out: its box and its corners (top left, top right, bottom right, bottom left). */
export type Hole = Box & { corners: readonly [number, number, number, number] };
/** Which corner the bubble's tail is on: bottom or top, left or right. */
export type Tail = "bl" | "br" | "tl" | "tr";

/**
 * A step's cut-out shape (board onbBox, onbMeasure; no padding, so no ring): round, a band the screen's width at the
 * target's height (Lunch's row, round 95), a card's section (round 96: the screen's width from under its hairline to 16
 * below it), the first row of a grouped list (its card's top corners, round 96), or the target's own corners.
 */
export type HoleShape = "round" | "band" | "section" | { radius: number } | { firstRow: number };

/** The cut-out for `shape` round the target's `box`, on a screen `width` wide. */
export function holeFor(shape: HoleShape, box: Box, width: number): Hole {
  if (shape === "band") return { x: 0, y: box.y, width, height: box.height, corners: [0, 0, 0, 0] };
  if (shape === "section") {
    const top = box.y + 1;
    return { x: 0, y: top, width, height: box.y + box.height + 16 - top, corners: [0, 0, 0, 0] };
  }
  const r = shape === "round" ? Math.min(box.width, box.height) / 2 : "radius" in shape ? shape.radius : shape.firstRow;
  const bottom = typeof shape === "object" && "firstRow" in shape ? 0 : r;
  return { ...box, corners: [r, r, bottom, bottom] };
}

/** The bubble's place (board onbBubble): its left and top, and its tail's corner. */
export type BubblePlace = { left: number; top: number; tail: Tail };

/** The bubble's gap from its target, its margin from the screen's sides, and the room it leaves at the foot. */
export const BUBBLE = { gap: 8, edge: 16, foot: 100 } as const;

/**
 * Where the bubble goes (board onbBubble): 8 from its target's box (a card section's for a card step), under it unless
 * the step says above (`up`) or it would come within 100 of the foot. A target in a preview card (`card`) puts it beside
 * the card instead; one in the card's top half (its ×), 8 above the card, right-aligned with it, the tail bottom right.
 * A target wider than the bubble lines it up with its left edge, a narrower one centres it, 16 from the screen's edges;
 * the tail is on the corner nearest the target.
 */
export function bubbleAt(
  box: Box,
  size: { width: number; height: number },
  screen: { width: number; height: number },
  { up = false, card }: { up?: boolean; card?: Box | null } = {},
): BubblePlace {
  const { gap, edge, foot } = BUBBLE;
  const w = box.width;
  const cx = box.x + w / 2;
  const holder = card ?? box;
  const hTop = holder.y;
  const hBot = holder.y + holder.height;
  const topHalf = !!card && box.y + box.height / 2 < card.y + card.height / 2;
  const above = topHalf || up || hBot + gap + size.height > screen.height - foot;
  const want = topHalf ? box.x + w - size.width : w >= size.width ? box.x : cx - size.width / 2;
  const left = Math.max(edge, Math.min(screen.width - edge - size.width, want));
  const top = above ? hTop - gap - size.height : hBot + gap;
  const side = w >= size.width || cx <= left + size.width / 2 ? "l" : "r";
  const tail: Tail = topHalf ? "br" : (`${above ? "b" : "t"}${side}` as Tail);
  return { left, top, tail };
}
