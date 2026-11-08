/**
 * The landing page's scenes and the template tours: their words, and the sample the demos show, in one place. The
 * site's own name and slogan stay in site.ts. Figures are the demo phone's sample (public/landing/phone.html, a copy of
 * docs/design/expenses-template/poc.html plus the landing's demo additions): Sunday 15 November 2026, a RM 3,300 salary
 * with RM 2,030 of commitments, four past pay months of spending and the one under way. Where a demo phone reads a
 * figure off its own screen, the phone's value replaces the one here (`fig`).
 *
 * Bold inside a sentence is written `**like this**`.
 */

/** The hero phone's capture (HeroPhone.tsx), as the row beside the phone shows it once the phone saves it. */
export const HERO_SAVED = { item: "Leg day", note: "Saved to Exercise · Just now", value: "45 min" };

/** "You just speak.": one sentence, and where its parts land in the table. */
export type SpeakCell = "item" | "loc" | "cat" | "when" | "amt";
export const SPEAK = {
  /** The sentence as said, in parts; a part with `to` drops into that cell, the rest fade. `tight`: no space before it. */
  said: [
    { text: "Dinner with Shaun", to: "item" },
    { text: "at" },
    { text: "Jalan Telawi, Bangsar", to: "loc" },
    { text: ",", tight: true },
    { text: "129.50", to: "amt" },
  ] as { text: string; to?: SpeakCell; tight?: boolean }[],
  description:
    "You say “Dinner with Shaun at Jalan Telawi, Bangsar, 129.50”. storelah adds it to your Spending: Dinner with Shaun, at Jalan Telawi, Bangsar, Food, RM 129.50.",
  table: "Spending",
  app: "Expenses",
  columns: { item: "Item", loc: "Location", cat: "Category", when: "When", amt: "Amount" } as Record<SpeakCell, string>,
  /** The row it makes: what was said, and what it worked out (the category, and when). */
  added: { item: "Dinner with Shaun", loc: "Jalan Telawi, Bangsar", cat: "Food", when: "Just now", amt: "RM 129.50" } as Record<SpeakCell, string>,
  rows: [
    { item: "Grab to work", loc: "KL Sentral", cat: "Transport", when: "Yesterday", amt: "RM 16.50" },
    { item: "Cinema", loc: "Mid Valley Megamall", cat: "Entertainment", when: "13 Nov", amt: "RM 32.00" },
    { item: "Lunch", loc: "Damansara Uptown", cat: "Food", when: "12 Nov", amt: "RM 47.90" },
    { item: "Petrol", loc: "SS15, Subang Jaya", cat: "Transport", when: "11 Nov", amt: "RM 58.10" },
  ] as Record<SpeakCell, string>[],
};

/**
 * "Then let Claude analyse it.": one question and the answer Claude gives from storelah. The last full pay month in
 * the sample: 25 Sep – 24 Oct, RM 1,150 by category; the one before, RM 1,220 (Shopping RM 300).
 */
export const CHAT = {
  question: "How much did I spend over the last month?",
  /** The connector call, as Claude shows one, and what it read. */
  tool: "Using storelah: Total or group entries",
  detail: "Read 2 pay months of spending, 25 Aug – 24 Oct",
  lead: "You spent **RM 1,150** last month, from 25 Sep to 24 Oct.",
  chartLabel: "Spent by category, 25 Sep to 24 Oct",
  chartCaption: "By category, RM",
  currency: "RM",
  categories: [
    { name: "Food", value: 560 },
    { name: "Transport", value: 240 },
    { name: "Shopping", value: 210 },
    { name: "Fun", value: 90 },
    { name: "Health", value: 50 },
  ],
  /** Each says what the chart doesn't: its figures stay on its bars (one fact, once). */
  takeaways: ["**Food was almost half**.", "**RM 70 less** than the month before.", "**Shopping fell the most**, from RM 300."],
  reply: "Reply…",
};

/** How many templates are still to come, each an outlined card after the ready ones (TOURS). */
export const TEMPLATES_TO_COME = 2;
export const TEMPLATE_SOON = "Coming soon";

export type WeekDay = { day: string; work: number; personal: number };
/** A tour's figure: shown as `value` until the phone reads its own (`fig`), counted up as its step comes in. */
export type FlowFig = { fig: string; value: string; prefix?: string; suffix?: string; countMs?: number };
export type FlowViz =
  /** Parts stacking up into their total (the commitments). */
  | { kind: "stack"; items: { label: string; value: number }[] }
  /** One total split in two, the second part growing in (the balance). */
  | { kind: "share"; rest: { label: string } & FlowFig; part: { label: string } & FlowFig }
  /** Two parts settling at their percentages from where they were. */
  | { kind: "split"; parts: ({ label: string; pct: number; from: number; tone: "soft" | "strong" } & FlowFig)[] }
  | { kind: "pills"; items: { label: string; tone: "list-1" | "list-2" }[] }
  | { kind: "chips"; items: { label: string; tone?: "list-2" }[] }
  /** The week's days with what is left on each, as a table; the phone's own week replaces these once it reads it. */
  | { kind: "week"; highlight: string; days: WeekDay[]; label: string; words: { work: string; personal: string; free: string } }
  | { kind: "tick"; label: string };
export type FlowStep = { line: string; big?: FlowFig; viz?: FlowViz };
export type Tour = {
  slug: string;
  name: string;
  /** Its card on the landing: the app as it opens. */
  card: string;
  /** The demo its phone runs, and the phone's first step (the Expenses setup starts at 0, before the salary). */
  demo: string;
  first: number;
  phoneTitle: string;
  /** The app's own colour, where a picture beside the phone shows what the phone shows (To-do's ticked tick). */
  accent?: string;
  intro: string;
  steps: FlowStep[];
  closing: string;
};

export const TOURS: Tour[] = [
  {
    slug: "expenses",
    name: "Expenses",
    card: "/landing/templates/expenses.webp",
    demo: "setup",
    first: 0,
    phoneTitle: "Setting up Expenses: salary, commitments, the saving plan and the daily rate, then the app opened",
    intro: "Let’s start with our Expenses template.",
    steps: [
      { line: "Your salary", big: { fig: "salary", value: "3,300", prefix: "RM" } },
      {
        line: "Your commitments",
        big: { fig: "commits", value: "2,030", prefix: "RM", countMs: 1150 },
        viz: {
          kind: "stack",
          items: [
            { label: "Rent", value: 750 },
            { label: "Myvi loan", value: 550 },
            { label: "To Mum", value: 300 },
            { label: "PTPTN", value: 200 },
            { label: "SPayLater", value: 180 },
            { label: "Phone", value: 50 },
          ],
        },
      },
      {
        line: "Your balance",
        big: { fig: "balance", value: "1,270", prefix: "RM" },
        viz: { kind: "share", rest: { label: "Commitments", fig: "commits", value: "2,030" }, part: { label: "Balance", fig: "balance", value: "1,270" } },
      },
      {
        line: "Your saving plan",
        viz: {
          kind: "split",
          parts: [
            { label: "Savings", pct: 39, from: 20, tone: "soft", fig: "savings", value: "500", prefix: "RM" },
            { label: "To spend", pct: 61, from: 80, tone: "strong", fig: "spend", value: "770", prefix: "RM" },
          ],
        },
      },
      { line: "We calculate your daily rate for you", big: { fig: "rate", value: "25", prefix: "RM", suffix: "a day" } },
    ],
    closing: "That’s Expenses.",
  },
  {
    slug: "todo",
    name: "To-do",
    card: "/landing/templates/todo.webp",
    demo: "todostory",
    first: 1,
    phoneTitle: "To-do: the two lists, a to-do said and saved, the week and one ticked off, then the app opened",
    // To-do's orange, as its header and ticks on the phone.
    accent: "#f76707",
    intro: "Our To-do template.",
    steps: [
      {
        line: "You have two lists: Work and Personal.",
        viz: {
          kind: "pills",
          items: [
            { label: "Work", tone: "list-1" },
            { label: "Personal", tone: "list-2" },
          ],
        },
      },
      // Only the line: it is what was said, and the phone saves it.
      { line: "You say “Dentist Thursday 3pm”." },
      { line: "We schedule it for you.", viz: { kind: "chips", items: [{ label: "Thu 19 Nov" }, { label: "3 pm" }, { label: "Personal", tone: "list-2" }] } },
      {
        line: "We keep your week simple.",
        viz: {
          kind: "week",
          highlight: "Thu",
          label: "Next week: what is left each day",
          words: { work: "Work", personal: "Personal", free: "Free" },
          days: [
            { day: "Mon", work: 2, personal: 1 },
            { day: "Tue", work: 1, personal: 0 },
            { day: "Wed", work: 1, personal: 0 },
            { day: "Thu", work: 1, personal: 1 },
            { day: "Fri", work: 1, personal: 0 },
            { day: "Sat", work: 0, personal: 1 },
            { day: "Sun", work: 0, personal: 1 },
          ],
        },
      },
      { line: "You tick it off. Done.", viz: { kind: "tick", label: "Buy groceries" } },
    ],
    closing: "That’s To-do.",
  },
];

export const tourOf = (slug: string) => TOURS.find((t) => t.slug === slug);

/**
 * A sentence's words, for text that comes in word by word: each marked bold or not (`**bold**`), and whether a space
 * comes before it (punctuation after a bold run stays attached).
 */
export function wordsOf(text: string): { word: string; bold: boolean; space: boolean }[] {
  const out: { word: string; bold: boolean; space: boolean }[] = [];
  let space = false;
  text.split("**").forEach((part, i) => {
    for (const t of part.split(/(\s+)/)) {
      if (!t) continue;
      if (/^\s+$/.test(t)) {
        space = true;
        continue;
      }
      out.push({ word: t, bold: i % 2 === 1, space: out.length > 0 && space });
      space = false;
    }
  });
  return out;
}

/** Each value's whole-percent share of their total. */
export const sharesOf = (values: number[]) => {
  const total = values.reduce((a, b) => a + b, 0);
  return values.map((v) => (total ? Math.round((v / total) * 100) : 0));
};
