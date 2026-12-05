// The first open (round 93, board v120 `onb.js`; PASS2.md C, COPY.md 1, DIRECTION.md 1): what the tour says and what
// its mic "hears". Pure, no React, so it is tested alone.
//
// Its example rows live only on the phone (./store.ts) and only while it runs: their ids carry EXAMPLE_PREFIX, so the
// API client refuses any request about one (lib/api/client.ts) and nothing about them ever reaches the server.
import type { TableRow } from "@storelah/shared/records/component-data";
import { EXPENSES_SLUG } from "@storelah/shared/templates/expenses";

/** Expenses' template (its slug is the older "personal-finance", as `lookOf` keys it) and To-do's. */
export const EXPENSES_TEMPLATE = EXPENSES_SLUG;
export const TODO_TEMPLATE = "todo" as const;

/** Whether the account has Expenses: an app made from its template. */
export const hasExpenses = (apps: readonly { templateSlug?: string | null }[]): boolean =>
  apps.some((a) => a.templateSlug === EXPENSES_TEMPLATE);

/** One step's card: its title, the one line under it ("" for none), and whether it is the last (Connect · Later). */
export type TourStep = { title: string; line: string; last?: true };

/** The five beats (COPY.md 1; the board's ONB_STEPS), with both apps on Home. Never "onboarding", "tour" or "setup". */
export const TOUR_STEPS: readonly TourStep[] = [
  { title: "Just say it", line: "Tap the mic, or hold it, and talk." },
  { title: "To-do and Expenses are here", line: "" },
  { title: "Not right? Say the fix", line: "Tap the row, then Edit. Or fix it by hand." },
  { title: "Tap an app to see everything", line: "Swipe sideways for the next app." },
  { title: "Connect your AI", line: "Ask it about anything you saved.", last: true },
];

/** The beats by what they point at, in TOUR_STEPS' order. */
export const STEP = { mic: 0, apps: 1, fix: 2, open: 3, ai: 4 } as const;

/**
 * Beat `step`'s words for Home's apps. Both choices on the "Set up Expenses" popup make Expenses, so Home normally has
 * both; with To-do alone (Set up now, then the setup left unfinished: the popup doesn't come back) beat 2 says "To-do is
 * here" and beat 4 has no next app to swipe to (round 93, 6 Dec).
 */
export function tourStep(step: number, expenses: boolean): TourStep {
  const words = TOUR_STEPS[step];
  if (expenses) return words;
  if (step === STEP.apps) return { ...words, title: "To-do is here" };
  if (step === STEP.open) return { ...words, line: "" };
  return words;
}

/** The page dots' one label (COPY.md 1, "What VoiceOver hears"). */
export const stepLabel = (step: number): string => `Step ${step + 1} of ${TOUR_STEPS.length}`;

/** The template an example row goes to, by its slug (Expenses' is "personal-finance"), and the table of it. */
export type ExampleTemplate = typeof EXPENSES_TEMPLATE | typeof TODO_TEMPLATE;

/** The two apps the tour shows ("To-do and Expenses are here"). */
export const TOUR_APPS: readonly string[] = [TODO_TEMPLATE, EXPENSES_TEMPLATE] satisfies ExampleTemplate[];

/**
 * Whether the tour can start over Home: it has To-do (round 93, 6 Dec: a new account starts with it). Expenses is
 * normally beside it, made by either answer to the "Set up Expenses" popup, which is answered first.
 */
export const tourCanStart = (apps: readonly { templateSlug?: string | null }[]): boolean =>
  apps.some((a) => a.templateSlug === TODO_TEMPLATE);

/** What the mic "hears" on the first and second go (digits, as live speech-to-text writes them), and where it lands. */
export type SaidLine = {
  heard: string;
  template: ExampleTemplate;
  table: string;
  data: (today: string) => Record<string, unknown>;
};

export const TOUR_SAY: readonly SaidLine[] = [
  {
    heard: "Lunch 12",
    template: EXPENSES_TEMPLATE,
    table: "expenses",
    data: (today) => ({ item: "Lunch", amount: 12, category: "food", date: today }),
  },
  {
    heard: "Call the dentist at 4 pm",
    template: TODO_TEMPLATE,
    table: "personal",
    data: (today) => ({ what: "Call the dentist", date: today, time: "16:00", done: false, priority: "normal" }),
  },
];

/** Beat 3's row came out wrong (6 am); the preview's Edit says the fix and it becomes 6 pm. */
export const TOUR_FIX = {
  heard: "Make it 6 pm",
  template: TODO_TEMPLATE,
  table: "personal",
  data: (today: string) => ({
    what: "Pick up the parcel",
    date: today,
    time: "06:00",
    done: false,
    priority: "normal",
  }),
  fixed: { time: "18:00" },
};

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

/**
 * An example row on the phone: the template and table it shows under, the row as a table read gives it, and which of
 * TOUR_SAY's lines put it there (none for beat 3's row).
 */
export type ExampleRow = { template: ExampleTemplate; table: string; row: TableRow; said?: number };

/**
 * When example row number `n` (1, 2, 3 …) was added: now, and at least `n` seconds after the tour started (ms), so each
 * one leads Recently added in the order it came, as the board's onbNow does.
 */
export const addedAt = (n: number, startedAt: number, now: number): number => Math.max(now, startedAt + n * 1000);

/** Example row number `n`, added `at` (ms), with the line's values for `today`. */
export function exampleRow(
  n: number,
  line: { template: ExampleTemplate; table: string; data: (today: string) => Record<string, unknown> },
  today: string,
  addedMs: number,
  said?: number,
): ExampleRow {
  const at = new Date(addedMs).toISOString();
  // Said by voice, as a capture's row is: the person's own, never the app's read-only kind (source "app").
  const row = {
    id: `${EXAMPLE_PREFIX}${n}`,
    seq: 0,
    data: line.data(today),
    source: "voice",
    createdAt: at,
    updatedAt: at,
  };
  return { template: line.template, table: line.table, row, ...(said == null ? {} : { said }) };
}

/**
 * Which of TOUR_SAY's lines beat 1's mic says for these apps: both, or only To-do's on a Home without Expenses ("Lunch
 * 12" would have no app to land in).
 */
export const tourLines = (apps: readonly { templateSlug?: string | null }[]): readonly number[] => {
  const expenses = hasExpenses(apps);
  return TOUR_SAY.flatMap((line, i) => (expenses || line.template !== EXPENSES_TEMPLATE ? [i] : []));
};

/** The next line the mic says on beat 1 (the first of `lines` not yet saved), or null once all are. */
export function nextLine(saved: readonly ExampleRow[], lines: readonly number[]): number | null {
  return lines.find((n) => !saved.some((r) => r.said === n)) ?? null;
}

/** The words as they come, one more word each tick: "Lunch", "Lunch 12". */
export const wordsAt = (heard: string, words: number): string => heard.split(" ").slice(0, words).join(" ");
