/**
 * The block catalogue (docs/architecture/template-foundation.md sections 2 and 3): every block a `blocks` card may draw,
 * every tap action, and the other vocabularies a template may name, each with the catalogue version it arrived in
 * (`since`). A build sends the newest version it draws as `x-catalogue`; the server hides a template that needs more.
 *
 * Blocks are named for what a person sees and take only tones and enums, never a colour, size or spacing. Each block's
 * schema is closed. A node's `kids` and `fallback` are left open here and walked by code (./check.ts), because the
 * shared validator has no recursive keyword.
 *
 * Adding to any vocabulary here: its entry with the next `since`, CATALOGUE_VERSION raised to it, a mobile view and a
 * fixture. The phone's `DRAWN_CATALOGUE` rises to it with the view, not before.
 */
import { Type, type TObject, type TSchema } from "@sinclair/typebox";
import { FILTER_OPS } from "../registry/custom";
import { AGGREGATES, BUCKETS } from "../registry/vocab";

/** The newest catalogue version: the highest `since` below. */
export const CATALOGUE_VERSION = 6;

/** The header a build sends with the catalogue version it knows. A request with `x-client` and none is version 0. */
export const CATALOGUE_HEADER = "x-catalogue";

const closed = <T extends Record<string, TSchema>>(props: T) => Type.Object(props, { additionalProperties: false });
const opt = Type.Optional;
const literals = <V extends string>(values: readonly V[]) => Type.Union(values.map((v) => Type.Literal(v)));
const Key = Type.String({ minLength: 1, maxLength: 64, pattern: "^[a-z][a-z0-9_]*$" });
/** A state, read or component key in camel or snake case. */
const Name = Type.String({ minLength: 1, maxLength: 40, pattern: "^[A-Za-z][A-Za-z0-9_]*$" });

// ---- bindings ----------------------------------------------------------------------------------------------------------

/** What a reference reads: an engine group (`now`, `page`), a read, the card's state, or the row a list is drawing. */
export const SCOPES = ["now", "page", "read", "state", "item"] as const;
export type Scope = (typeof SCOPES)[number];

/** `$now.left`, `$page.days`, `$read.cats.sum`, `$state.dayPick`, `$item.date`, `$item`. */
export const REF_PATTERN = "^\\$(now|page|read|state|item)(\\.[A-Za-z][A-Za-z0-9_]*)*$";
export const Ref = Type.String({ maxLength: 80, pattern: REF_PATTERN });

/** Text with holes, `{now.limit|rmShort}`, and `**` for bold. */
export const Text = (maxLength = 160) => Type.String({ minLength: 1, maxLength });

/**
 * Money formats read ringgit; `days` counts "1 day", "10 days"; `dayMonth` shows a day as "25 Oct", `ordinalMonth` as
 * "15th November" and `ordinalShort` as "25th Oct".
 */
export const FORMATS = ["rm", "rmShort", "rm2", "number", "percent", "days", "dayMonth", "ordinalMonth", "ordinalShort"] as const;
export type Format = (typeof FORMATS)[number];
const FormatSchema = literals(FORMATS);

export const COMPARE_OPS = ["gt", "gte", "lt", "lte", "eq", "neq"] as const;
export const VALUE_OPS = ["add", "sub", "mul", "div", "min", "max"] as const;

/** A number written in the config, or a reference. */
const Operand = Type.Union([Type.Number(), Ref]);
/** One arithmetic step, as `custom` has it. Only over reads: ./check.ts refuses it over a money value. */
export const Calc = closed({ op: literals(VALUE_OPS), a: Operand, b: Operand });
export const Value = Type.Union([Ref, Type.Number(), Calc]);

/**
 * A condition: a reference, `{ not }`, `{ all }`, or a comparison. `not` and `all` take conditions in turn, so their
 * insides are walked by code too.
 */
export const Cond = Type.Union([
  Ref,
  closed({ not: Type.Unknown() }),
  closed({ all: Type.Array(Type.Unknown(), { minItems: 1, maxItems: 8 }) }),
  closed({ value: Value, op: literals(COMPARE_OPS), than: Operand }),
]);

// ---- tones -------------------------------------------------------------------------------------------------------------

/**
 * Tones by meaning. The apps map each one to their own colours. `list1` and `list2` are an app's first and second list,
 * such as To-do's Work and Personal; `accent` is the app's own colour (To-do's orange, Expenses' cyan); `good` says all
 * is well (To-do's "You're all caught up this week."); `used` is what has been spent of the money to spend (Salary
 * breakdown's Already spent, revision 11).
 */
export const TONES = ["plain", "quiet", "in", "commit", "spend", "kept", "over", "list1", "list2", "accent", "good", "used"] as const;
const Tone = literals(TONES);

// ---- actions -----------------------------------------------------------------------------------------------------------

/** Fixed drawers a tap may open. */
export const SHEETS = [{ name: "moveStart", since: 1 }] as const;
export type Sheet = (typeof SHEETS)[number]["name"];

/** Where `navigate` may go. */
export const PLACES = ["data"] as const;

export const ACTIONS = [
  { name: "set", since: 1, schema: closed({ do: Type.Literal("set"), state: Name, to: Type.Union([Ref, Type.String({ maxLength: 40 }), Type.Number(), Type.Boolean(), Type.Null()]) }) },
  { name: "toggle", since: 1, schema: closed({ do: Type.Literal("toggle"), state: Name }) },
  { name: "openSheet", since: 1, schema: closed({ do: Type.Literal("openSheet"), sheet: literals(SHEETS.map((s) => s.name)), pm: opt(Ref) }) },
  { name: "scrollTo", since: 1, schema: closed({ do: Type.Literal("scrollTo"), component: Name }) },
  { name: "navigate", since: 1, schema: closed({ do: Type.Literal("navigate"), to: literals(PLACES), table: opt(Key) }) },
  { name: "toggleDone", since: 1, schema: closed({ do: Type.Literal("toggleDone"), row: Ref }) },
  /** Opens the entry a list is drawing in its drawer, as Data opens a row. */
  { name: "openRow", since: 2, schema: closed({ do: Type.Literal("openRow"), row: Ref }) },
] as const;
export type ActionName = (typeof ACTIONS)[number]["name"];

/**
 * A tap: an ordered list of actions. Each is checked against its own schema by code (./check.ts), so a build that
 * doesn't know an action can skip it rather than refuse the card.
 */
export const TapList = Type.Array(Type.Object({ do: Type.String({ minLength: 1, maxLength: 40 }) }), { minItems: 1, maxItems: 6 });
const Tap = opt(TapList);

// ---- blocks ------------------------------------------------------------------------------------------------------------

/** What every node has: its block, its id, the subtree an older build draws instead, and whether it may be left out. */
const NODE = {
  b: Type.String({ minLength: 1, maxLength: 40 }),
  id: Name,
  fallback: opt(Type.Unknown()),
  optional: opt(Type.Boolean()),
};
const Kids = Type.Array(Type.Unknown(), { minItems: 1, maxItems: 24 });
const block = <T extends Record<string, TSchema>>(props: T) => closed({ ...NODE, ...props });

/** A line of words, shown when its condition holds: a sentence of the reasoning runs to 240. */
const Line = closed({ if: opt(Cond), text: Text(240) });
/** A key row: a label, its figure, and one line of detail on tap. */
const KeyRow = closed({
  label: Text(60),
  value: Value,
  format: opt(FormatSchema),
  tone: opt(Tone),
  sign: opt(literals(["plus", "minus"] as const)),
  detail: opt(Text()),
  /** A small line under the label, always shown. */
  note: opt(Text(80)),
  /** Drawn as a hidden amount until this state is true (the eye). */
  hiddenUnless: opt(Name),
  /** The eye itself beside the figure, which flips `hiddenUnless`. */
  eye: opt(Type.Boolean()),
  if: opt(Cond),
});
/** A part of a row of Salary breakdown's tree: its label, its figure and its tone (revision 11, To spend's two). */
const BreakdownPart = closed({ label: Text(40), value: Value, tone: Tone });
/** A row of Salary breakdown's tree (`breakdown`). */
const BreakdownRow = closed({
  label: Text(40),
  value: Value,
  format: opt(FormatSchema),
  tone: Tone,
  hollow: opt(Type.Boolean()),
  kids: opt(literals(["commitments", "categories"] as const)),
  open: opt(Type.Boolean()),
  of: opt(Value),
  gone: opt(Text(40)),
  overIf: opt(Cond),
  abs: opt(Type.Boolean()),
  note: opt(Text(80)),
  bar: opt(Type.Boolean()),
  parts: opt(Type.Array(BreakdownPart, { minItems: 2, maxItems: 4 })),
  if: opt(Cond),
});
/** A tile: a figure with its label above and a caption below. */
const Tile = closed({ label: Text(40), value: Value, format: opt(FormatSchema), caption: opt(Text(60)), overIf: opt(Cond), if: opt(Cond) });
/** The entries of a day, from a `days` read: each its title, a quieter line and a value, by field, and a tap. */
const SpentRows = closed({ rows: Ref, titleField: Key, subField: opt(Key), valueField: opt(Key), tap: opt(TapList) });

/**
 * A list a To-do card draws, by day: its name, the `days` read of its table, its tone, and the field shown under a
 * to-do's title (Work's type).
 */
const List = closed({ label: Text(40), days: Ref, tone: Tone, subField: opt(Key) });
const Lists = Type.Array(List, { minItems: 1, maxItems: 4 });
/**
 * A day's to-dos as rows, each list's under its name: a tick, the title with its list's `subField` under it, and the time
 * as a badge. A tap opens the row, the tick toggles it. A list cut at the rows its read sends a day ends with `more`,
 * where `{item.more}` is how many are left out.
 */
const DAY_ROWS = {
  titleField: Key,
  timeField: opt(Key),
  tap: Tap,
  tick: Tap,
  more: opt(Text(60)),
  /**
   * Revision 9 (round 51, `poc.html` `.pri-b`, no `since`): a to-do whose `field` holds `is` shows `text` as a small
   * badge before its time ("High" for a High priority); any other value shows nothing. An older build draws no badge.
   */
  badge: opt(closed({ field: Key, is: Text(40), text: Text(20) })),
};
/**
 * A set of to-dos across the lists, beyond a page (To-do's Overdue, Today, Tomorrow and This week): its `key` (what its
 * text state holds while it is shown), its name (`label`, "Overdue"), its word in a sentence (`word`, "overdue"), its
 * tone, what it says with none (`empty`), and per list a `rows` read of that list's to-dos still to do, its name, tone
 * and the field under a to-do's title. A rows read sends at most 24 and how many match (`count`).
 *
 * Catalogue 5 added, with no `since` (an older build ignores them): `soon`, one of the sets of which a summary says only
 * the first with any left; `oneDay`, a set whose to-dos are all on one day, so its fold doesn't name the day over them;
 * `noun: false`, a count said with no "item" after its word ("4 due today"); and `none`, what its count says at none in
 * place of the summary's ("none due today").
 */
const SetList = closed({ label: Text(40), rows: Ref, tone: Tone, subField: opt(Key) });
const DaySet = closed({
  key: Name,
  label: Text(40),
  word: Text(40),
  tone: Tone,
  empty: Text(60),
  lists: Type.Array(SetList, { minItems: 1, maxItems: 4 }),
  soon: opt(Type.Boolean()),
  oneDay: opt(Type.Boolean()),
  noun: opt(Type.Boolean()),
  none: opt(Text(20)),
});
const Sets = Type.Array(DaySet, { minItems: 1, maxItems: 4 });
/**
 * A day with no to-dos, by how far it is from today. Revision 10 (board round 75b, tdFree), no `since`: `none` on any
 * day while the lists hold no to-dos at all ("No to-dos yet"); an older build says the day's word. `laterOn` and `pastOn`
 * (board rounds 75b and 77, no `since`): a later or a past day under the week's strip by name, `{item.day}` being "Tue 2
 * Dec"; an older build says `later` or `past` there.
 */
const FreeWords = closed({
  today: Text(40),
  tomorrow: Text(40),
  later: Text(40),
  past: Text(40),
  laterOn: opt(Text(40)),
  pastOn: opt(Text(40)),
  none: opt(Text(40)),
});
/**
 * A piece of a `sentence`: its words, shown when its condition holds. A `chip` is a soft button round them (`plain` in
 * grey, `accent` a tint of the app's colour with its words in the app's ink), read out as its `label` when one is given,
 * and doing its `tap`; `stop` is kept right after it (a full stop that never wraps alone). A `line` goes on a line of
 * its own under the sentence, in its tone.
 */
const SentencePart = closed({
  text: Text(120),
  chip: opt(literals(["plain", "accent"] as const)),
  label: opt(Text(120)),
  tap: Tap,
  stop: opt(Text(4)),
  line: opt(Type.Boolean()),
  tone: opt(Tone),
  if: opt(Cond),
});

export type BlockEntry = {
  name: string;
  since: number;
  schema: TObject;
  /** The block draws its own children: a container. */
  container?: boolean;
  /** The block draws one row per item of a list, so `$item` may be read under it. */
  iterates?: boolean;
  /** Its tap lists (as TAP_KEYS and NESTED_TAP_KEYS name them) whose `$item` is an entry, which openRow may open. */
  entryTaps?: readonly string[];
};

export const BLOCKS: readonly BlockEntry[] = [
  // Layout.
  { name: "card", since: 1, container: true, schema: block({ kids: Kids }) },
  { name: "stack", since: 1, container: true, schema: block({ kids: Kids, gap: opt(literals(["s", "m", "l"] as const)) }) },
  { name: "row", since: 1, container: true, schema: block({ kids: Kids, align: opt(literals(["start", "between", "end"] as const)) }) },
  { name: "text", since: 1, schema: block({ text: Text(), style: opt(literals(["body", "caption", "eyebrow"] as const)), tone: opt(Tone), if: opt(Cond) }) },
  // Daily spending.
  { name: "title", since: 1, schema: block({ text: Text(60), info: Tap }) },
  { name: "reveal", since: 1, container: true, schema: block({ open: Cond, kids: Kids }) },
  // Its children in a bottom sheet, open while its bool state is. Older builds draw its `fallback`, a `reveal`.
  { name: "sheet", since: 2, container: true, schema: block({ state: Name, text: Text(60), sub: opt(Text(60)), kids: Kids }) },
  // `style: "sentence"` (catalogue 5, no `since`: an older build draws a line each): the lines shown run on as one
  // paragraph in the summary's type, each bold run a soft chip of the app's colour (`poc.html` `.why-lines`).
  { name: "lines", since: 1, schema: block({ lines: Type.Array(Line, { minItems: 1, maxItems: 24 }), style: opt(literals(["sentence"] as const)) }) },
  {
    name: "figure",
    since: 1,
    schema: block({
      value: Value,
      abs: opt(Type.Boolean()),
      format: opt(FormatSchema),
      overIf: opt(Cond),
      caption: opt(Text(60)),
      overCaption: opt(Text(60)),
      dotted: opt(Type.Boolean()),
      /** A figure it stands in for, struck through beside it when the two read differently. */
      was: opt(Value),
      /**
       * Revision 10 (board round 77, `.dfig .v.warn`), no `since`: while it holds and `overIf` doesn't, the figure is
       * underlined in yellow (below plan). An older build draws it plain.
       */
      warnIf: opt(Cond),
      tap: Tap,
    }),
  },
  { name: "meter", since: 1, schema: block({ share: Value, overIf: opt(Cond) }) },
  // `swipe: false` steps it by its state alone: arrows, or another card's page. Then it jumps there, as Salary breakdown
  // follows the pay month, unless `glide` keeps the glide and the height easing, as To-do's week does on its ‹ ›.
  { name: "pager", since: 1, container: true, schema: block({ kids: Kids, swipe: opt(Type.Boolean()), glide: opt(Type.Boolean()) }) },
  {
    name: "dayColumns",
    since: 1,
    iterates: true,
    schema: block({
      days: Ref,
      line: opt(Value),
      /** What was planned a day: a soft line over a light area, behind the days that have passed. */
      zone: opt(Value),
      /** What a day ahead may take: a grey bar on each, and behind today's. None on a page that has passed. */
      forecast: opt(Value),
      pick: opt(Name),
      caption: Text(80),
      pastCaption: opt(Text(80)),
      futureCaption: opt(Text(80)),
      /** The key under a page with a forecast: actual only where a day has come. */
      legend: opt(closed({ actual: Text(40), forecast: Text(40) })),
      /**
       * Revision 10 (board rounds 76 and 77, `fcA2`), no `since`: what was planned a day as a dotted line across the
       * chart with no label (`plan`), and the `key` under it: `spent` where a day has come, then `plan`. Revision 10's
       * `last` (the pay month before's day as a hatched bar on each day to come) and `commits` (each commitment as a dot
       * under the bars), with the key's `last` and `commit`, are no longer drawn since board v127 (round 97: "remove
       * forecasted spending"); an app not yet upgraded may still hold them.
       */
      plan: opt(Value),
      last: opt(Type.Boolean()),
      commits: opt(Type.Boolean()),
      key: opt(closed({ spent: Text(40), last: opt(Text(40)), plan: Text(40), commit: opt(Text(40)) })),
      /**
       * Board v127 (round 97, cmChart), no `since`: the commitments paid so far, from the days' `out` items, as a small
       * step line under the chart, its words above it by the pay month on show: under way ("Commitments paid so far",
       * paid of all), passed ("Commitments paid") or to come ("Commitments to pay", all). An older build leaves it out.
       */
      paid: opt(closed({ caption: Text(40), pastCaption: Text(40), futureCaption: Text(40) })),
      tips: opt(
        closed({
          today: opt(Text(40)),
          empty: opt(Text(40)),
          later: opt(Text(40)),
          line: opt(Text(120)),
          actual: opt(Text(40)),
          forecast: opt(Text(40)),
          /** A hatched bar's: "Last month (25 Oct) RM 12". */
          last: opt(Text(40)),
          /** Board v127: a day before setup, counted on plan, which has no point on the line. */
          before: opt(Text(40)),
        }),
      ),
    }),
  },
  // Calendar.
  {
    name: "monthHeader",
    since: 1,
    schema: block({
      text: Text(60),
      /** A small line above the month. */
      eyebrow: opt(Text(40)),
      /** The info icon beside the month. */
      info: Tap,
      /**
       * `page`: the header above a whole page of cards, set larger. `day`: the date picked (`pick`) large, with its month
       * and year under it; with none, today's on the month that holds it, else the month's name over its year. `cycle`
       * (catalogue 5, no `since`): `day` over a pay month, which goes by the month it ends in. A build on catalogue 4
       * named a `day` page by the month it starts in, so a pay month isn't sent to it as `day`: it doesn't know `cycle`,
       * and draws the plain name (`text`) with its ‹ ›.
       */
      size: opt(literals(["page", "day", "cycle", "title"] as const)),
      /**
       * Revision 10 (board round 78, calHeadInner), no `since`: with `size: "title"`, the card's title in its place
       * (`.ctitle`, as the `title` block draws it) with `info` as its ⓘ, ‹ › on the right of the same row; `text` is no
       * longer shown, but read out with the ⓘ and said when the page changes. An older build shows `text`.
       */
      title: opt(Text(40)),
      /**
       * `size: "title"` (revision 8, `poc.html` v88 calHeadInner, tdMonthHead): one row, `text` as the title, 500 14/20, on
       * the middle of ‹ ›, no large day and no key. With `year`, the year of the page's end follows it when that isn't
       * today's ("November 2027"). No `since`: a build that doesn't know `title` draws its plain row of `text` and ‹ ›.
       */
      year: opt(Type.Boolean()),
      /**
       * A switch under the title row between the calendar's views (`poc.html` v88 `.cv-seg`, "Heatmap | Activity"): its
       * text state and each view's key and words, the first the default. No `since`: an older build has no switch.
       */
      views: opt(closed({ state: Name, options: Type.Array(closed({ key: Name, label: Text(20) }), { minItems: 2, maxItems: 3 }) })),
      /** The date state `size: "day"` or `"cycle"` shows. */
      pick: opt(Name),
      /** A quiet line under the month, with no gap: "This week". */
      sub: opt(Text(60)),
      /**
       * Away from the page that holds today, a small button of these words beside `sub` that brings it back (`poc.html`
       * v70 `.wk-today`, To-do's week). Catalogue 5, no `since`: an older build has its arrows alone.
       */
      today: opt(Text(20)),
      /**
       * Revision 10 (board round 53, tdWeekHead), no `since`: with `size: "title"`, a round back-to-today icon left of
       * ‹ › in place of `today`'s button, shown whenever today isn't the day in view: on another page, another day picked
       * (the date state `pick`) or a set shown (the text state `set`). It picks today on this page and clears the set.
       */
      home: opt(closed({ pick: Name, set: opt(Name) })),
      /** A colour key beside the month: a dot in each tone and its word. */
      key: opt(Type.Array(closed({ label: Text(40), tone: Tone }), { minItems: 1, maxItems: 4 })),
      arrows: opt(Type.Boolean()),
      pill: opt(closed({ text: Text(60), tap: TapList })),
    }),
  },
  { name: "note", since: 1, iterates: true, schema: block({ text: opt(Text()), lines: opt(Ref), if: opt(Cond) }) },
  /**
   * Catalogue 5's look, To-do's calendar (`poc.html` v69 `#cal-card.tcal`), with no `since`: `weekdays: "bar"`, "Mon" to
   * "Sun" in a tinted bar over taller dates, and `key`, each mark's sign and word under the grid. An older build draws
   * the letters and no key.
   */
  {
    name: "payCalendar",
    since: 1,
    iterates: true,
    schema: block({
      days: Ref,
      pick: Name,
      marks: opt(Type.Boolean()),
      weekdays: opt(literals(["bar", "plain"] as const)),
      key: opt(Type.Array(closed({ label: Text(40), tone: Tone, sign: literals(["plus", "minus"] as const) }), { minItems: 1, maxItems: 4 })),
      /**
       * Revision 8 (`poc.html` v88 calPage), no `since`: with `weekdays: "plain"`, "Mon" to "Sun" with no fill over 48 pt
       * cells and the date marks; `view`, the text state the header's switch sets, picks the Heatmap (`heat`, the
       * default) or Activity (the `key`'s dots). `heat` fills a day by what it spent over `per` (`$page.perDay`): below
       * `steps[0]` step 1, up to and including `steps[1]` step 2, past it step 3; its key `label` and three `words`. An
       * older build draws the letters, the signs and their key.
       */
      view: opt(Name),
      /**
       * Revision 10 (board round 78, heatKey), no `since`: `percent` says the key's steps in percentages of the daily plan
       * worked out from `steps` ("< 50%", "50–100%", "> 100%"), in place of `words`, which an older build draws. From
       * board round 80 a build draws a `percent` heat in four steps, render/calendar.ts HEAT_CUTS ("< 33%", "33–66%",
       * "66–100%", "> 100%"); `steps` and `words` stay for the builds before it. A third step here would break them.
       */
      heat: opt(
        closed({
          per: Ref,
          steps: Type.Array(Type.Number({ minimum: 0 }), { minItems: 2, maxItems: 2 }),
          label: Text(40),
          words: Type.Array(Text(20), { minItems: 3, maxItems: 3 }),
          percent: opt(Type.Boolean()),
        }),
      ),
    }),
  },
  { name: "keyRows", since: 1, iterates: true, schema: block({ rows: opt(Type.Array(KeyRow, { minItems: 1, maxItems: 24 })), items: opt(Ref), format: opt(FormatSchema), shades: opt(Tone), if: opt(Cond) }) },
  {
    name: "dayCards",
    since: 1,
    iterates: true,
    entryTaps: ["spentRows.tap"],
    schema: block({
      days: Ref,
      pick: Name,
      /** Above a picked day's cards, its date: bold runs larger. */
      head: opt(Text(60)),
      empty: opt(Text(60)),
      spentLabel: opt(Text(40)),
      spentTap: Tap,
      /** What was spent opens in place into these rows, the picked day's. */
      spentRows: opt(SpentRows),
      /** The spent rows all listed, with no fold, over one line of this name with what they came to (catalogue 5). */
      total: opt(Text(40)),
      /**
       * The day's commitments as one card, as its spending is (`poc.html` v70 commitCard): a row each, opening in place to
       * its details, over one line of this name with what they come to ("Total commitments"). Catalogue 5, no `since`:
       * an older build draws a card each.
       */
      commitTotal: opt(Text(40)),
      hiddenUnless: opt(Name),
      /**
       * Revision 8 (`poc.html` v88 SHEETS["exp-day"], calDayBody), no `since`: `in: "sheet"` opens the day picked in a
       * sheet ("Today", or its weekday, over its date): money in as one card over `salaryTotal` when every row is the
       * salary, else `moneyTotal`; the commitments' card; what was spent; `nothing` on a day that can't have spending
       * with nothing on it. An older build draws the cards inline under the grid.
       */
      in: opt(literals(["sheet"] as const)),
      today: opt(Text(20)),
      moneyTotal: opt(Text(40)),
      salaryTotal: opt(Text(40)),
      nothing: opt(Text(60)),
      /**
       * Round 93 (board v120 calDayBody), no `since`: a day with nothing on it at all, not today, says this ("No
       * spending") in place of `empty`, which the quiet line under its other cards keeps. An older build says `empty`.
       */
      emptyDay: opt(Text(60)),
      /**
       * Revision 10 (board round 75b, calDayBody), no `since`: today with nothing on it at all says `empty` "yet" over a
       * button of these words that adds a spend on it, to the card's own table. An older build has no button.
       */
      add: opt(Text(40)),
    }),
  },
  { name: "limitBar", since: 1, iterates: true, schema: block({ days: Ref, pick: Name, label: Text(40), tip: opt(Text(120)) }) },
  // Salary breakdown.
  { name: "hiddenAmount", since: 1, schema: block({ value: Value, format: opt(FormatSchema), show: Name }) },
  { name: "stackedBar", since: 1, schema: block({ parts: Type.Array(closed({ label: Text(40), value: Value, tone: Tone }), { minItems: 1, maxItems: 6 }) }) },
  /**
   * Salary breakdown's "Bar and tree" (board rounds 75b to 77, bkBar, bkTree): one thin bar of the rows shown, in order,
   * then the rows as a tree, each its dot in its tone, its label and its figure. A row with `kids` opens in place onto
   * its children (`commitments`: the pay month's commitments by name, from `days`' out items; `categories`: what was
   * spent on, from the `cats` series read, the `top` largest and the rest as `other`, each in its shade of `shades`),
   * open at first with `open`; in the bar, `categories` splits the row into them. `hollow` draws its dot as a ring and
   * its part as a pale fill with an edge (what is still free to spend). With `of`, the figure reads "RM 120 of 200"
   * while `overIf` holds, and the bar shows what is gone (`of` less the value) as a dashed outline tipped `gone`. `abs`
   * shows the figure without its sign, `note` a quiet line under the row, and `bar: false` keeps a row out of the bar.
   * `parts` (revision 11, board rounds 81b and 82, no `since`): the row is what its parts come to, one part of the bar in
   * its tone; it opens in place onto them, each with a square swatch in its tone, and while open its part of the bar
   * splits into theirs. Its `value` is what an older build draws as the row, with no parts.
   */
  {
    name: "breakdown",
    since: 6,
    schema: block({
      rows: Type.Array(BreakdownRow, { minItems: 1, maxItems: 8 }),
      days: opt(Ref),
      cats: opt(Ref),
      top: opt(Type.Integer({ minimum: 1, maximum: 6 })),
      other: opt(Text(20)),
      shades: opt(Tone),
    }),
  },
  { name: "ring", since: 1, schema: block({ series: Ref, center: opt(Text(40)), shades: opt(Tone), empty: opt(Text(60)) }) },
  // Any card: figures side by side.
  { name: "tiles", since: 2, schema: block({ tiles: Type.Array(Tile, { minItems: 1, maxItems: 4 }) }) },
  // Any card: a to-do list with its check. Schema and fixture only until a template uses it.
  { name: "taskRows", since: 1, iterates: true, entryTaps: ["tap"], schema: block({ rows: Ref, title: Key, due: opt(Key), tap: Tap, empty: opt(Text(60)) }) },
  // To-do: the week and the month, each list's to-dos by day.
  /**
   * The page's seven days as tiles, Monday first: the short day (`today` on today's), then each list with to-dos still to
   * do that day, how many and its word, else `free` (nothing that day) or `allDone`. A tap picks a day and opens its
   * list (`show`); on the day picked it folds or opens it. Nothing picked is today, on the week that holds it.
   */
  // `dots` (catalogue 5, no `since`): a dot under the tiles for each week of the week's month, the week on show a dash.
  // `strip` (revision 9, board v93 `.wk-strip`, no `since`): one row of seven days, each its weekday over its date, the
  // day in focus on the soft blue disc; an older build draws the tiles.
  {
    name: "weekTiles",
    since: 3,
    schema: block({ lists: Lists, pick: Name, show: Name, today: Text(20), free: Text(40), allDone: Text(40), set: opt(Name), dots: opt(Type.Boolean()), strip: opt(Type.Boolean()) }),
  },
  /**
   * The day the week's tiles picked (`pick`, today when none): its weekday (`today` on today) and date, folding the
   * list below open while `show` is, then its to-dos, or `empty`. While its text state `set` holds one of `sets`, that
   * set in the day's place: its name, how many are left (`one`, `many`, `allDone`), and its to-dos by day, each under
   * the day's name.
   *
   * From catalogue 5 on (prototype v70, no `since`) the to-dos are a checklist, one list in time order across the lists.
   * `group` (its bool `state`, the button's `label`, and `other` for a to-do with no `subField`) puts a button beside
   * the head that groups them by list, "0/2 · Work", and a list's `subField` as headings under it ("Task", "Meeting").
   * An older build lists each list under its name.
   */
  {
    name: "dayList",
    since: 3,
    iterates: true,
    entryTaps: ["tap", "tick"],
    schema: block({
      lists: Lists,
      pick: Name,
      show: Name,
      today: Text(20),
      empty: Text(60),
      ...DAY_ROWS,
      set: opt(Name),
      sets: opt(Sets),
      tomorrow: opt(Text(20)),
      one: opt(Text(20)),
      many: opt(Text(20)),
      allDone: opt(Text(40)),
      group: opt(closed({ state: Name, label: Text(40), other: Text(20) })),
      // Revision 9 (no `since`), under the week's strip: no head of its own and never folded, its to-dos in the day
      // sheet's single lines, a day with none said as the day sheet says it (`free`, `add`). An older build draws its
      // head and `empty`.
      bare: opt(Type.Boolean()),
      free: opt(FreeWords),
      add: opt(Text(40)),
    }),
  },
  /**
   * The page's month as a grid, Monday first, each date with a badge per list of how many are still to do. A tap picks a
   * date, again unpicks it. With `key`, a dot and the name of each list under the grid.
   */
  {
    name: "monthGrid",
    since: 3,
    schema: block({
      lists: Lists,
      pick: Name,
      key: opt(Type.Boolean()),
      /**
       * Revision 8 (`poc.html` v88 tdMonthPage, `ld1` to `ld5`), no `since`: each date shaded by how many of its to-dos
       * are left, 1 to 5 or more, with no badges, "Mon" to "Sun" with no fill, and its key under the grid (`label`, then
       * a swatch and word per step). An older build draws its badges and the lists' key.
       */
      shade: opt(closed({ label: Text(20), steps: Type.Array(Text(4), { minItems: 5, maxItems: 5 }) })),
    }),
  },
  /**
   * The picked date's lists: `head`, then a card per list with to-dos that day, its name and how many are `left`, or
   * `allDone`, opening in place, one at a time, into its rows. `empty` when the date has none.
   */
  {
    name: "listCards",
    since: 3,
    iterates: true,
    entryTaps: ["tap", "tick"],
    schema: block({
      lists: Lists,
      pick: Name,
      head: Text(60),
      empty: Text(60),
      left: Text(40),
      allDone: Text(40),
      ...DAY_ROWS,
      /**
       * Revision 8 (`poc.html` v88 SHEETS["td-day"], tdLines, tdFree), no `since`: `in: "sheet"` opens the date picked in
       * a sheet ("Today", or its weekday, over its date), one list in time order; with none, `free`'s words for today,
       * tomorrow, a later day or a past one, and from today on a button of `add`'s words that adds a to-do on that date.
       * An older build draws a card per list under the grid.
       */
      in: opt(literals(["sheet"] as const)),
      today: opt(Text(20)),
      free: opt(FreeWords),
      add: opt(Text(40)),
    }),
  },
  /**
   * One sentence of what's left in each of `sets`: `lead`, then each set's count as a button ("1 overdue item": its
   * number, or `none`, its `word`, then `item` or `items`), joined by `and`. A tap shows that set (its text state `set`),
   * again goes back. A set with none left is left out, unless it is shown. With none left in any: `empty` when the
   * lists hold no to-dos at all, else `clear`, then `hint`. Drawn on the app page only, never on Home.
   */
  {
    name: "dueSummary",
    since: 4,
    schema: block({
      sets: Sets,
      set: Name,
      lead: Text(40),
      and: Text(20),
      item: Text(20),
      items: Text(20),
      none: Text(20),
      empty: Text(80),
      clear: Text(80),
      hint: Text(80),
    }),
  },
  /**
   * To-do's summary from prototype v69, on the app page and on Home: "You have 1 overdue item and 4 due today." As
   * `dueSummary`, but of the `soon` sets only the first with any left is said, a count reads as its set says it (`noun`,
   * `none`), the last count keeps `stop` after it, and with none of the soon sets said, `caughtUp` follows in green.
   * `ahead`, value reads of how many are still to do from today on, tell "caught up" from `clear`. On Home a count opens
   * the app page with its set shown. A new name, so an older build, which would say the new sets in revision 2's words,
   * leaves it out (`optional`).
   */
  {
    name: "dueSentence",
    since: 5,
    schema: block({
      sets: Sets,
      set: Name,
      lead: Text(40),
      and: Text(20),
      item: Text(20),
      items: Text(20),
      none: Text(20),
      stop: opt(Text(4)),
      empty: Text(80),
      clear: Text(80),
      hint: Text(80),
      caughtUp: opt(Text(80)),
      ahead: opt(Type.Array(Ref, { minItems: 1, maxItems: 4 })),
    }),
  },
  /**
   * Words and soft buttons as one sentence, wrapping as one row, then lines of their own under it (`poc.html` v69
   * pmSum: "This cycle [25th Oct – 24th Nov] you've spent [RM 806]." over "RM 108 over plan so far."). On Home a chip
   * opens the app page.
   */
  { name: "sentence", since: 5, schema: block({ parts: Type.Array(SentencePart, { minItems: 1, maxItems: 12 }) }) },
];

const BY_NAME = new Map(BLOCKS.map((b) => [b.name, b]));
export const blockEntry = (name: string): BlockEntry | undefined => BY_NAME.get(name);
const ACTION_BY_NAME = new Map<string, (typeof ACTIONS)[number]>(ACTIONS.map((a) => [a.name, a]));
export const actionEntry = (name: string) => ACTION_BY_NAME.get(name);

/**
 * Where a tap list sits on each block that has one. A pill's and a day's spent rows' sit one level down, and each part
 * of a sentence has its own.
 */
export const TAP_KEYS = ["info", "tap", "spentTap", "tick"] as const;
export const NESTED_TAP_KEYS = ["pill", "spentRows"] as const;
export const LIST_TAP_KEYS = ["parts"] as const;

// ---- the card's own config ---------------------------------------------------------------------------------------------

/** A read's period: a calendar preset, or a pay month; `offset` from the current one, or the page the pager is on. */
export const PERIOD_BYS = ["calendar", "payMonth"] as const;
export const CALENDAR_PRESETS = ["today", "week", "month", "year"] as const;
export const ReadPeriod = closed({
  by: literals(PERIOD_BYS),
  preset: opt(literals(CALENDAR_PRESETS)),
  offset: opt(Type.Union([Type.Integer({ minimum: -24, maximum: 24 }), Type.Literal("page")])),
  field: opt(Key),
  toDate: opt(Type.Boolean()),
  /** Everything dated up to the period's end, earlier periods included: today's to-dos with the overdue ones rolled in. */
  upTo: opt(Type.Boolean()),
  /** Everything dated from the period's start on, later periods included: every to-do from today. */
  onward: opt(Type.Boolean()),
  /** No earlier than this many days after today: this week's with 2 is the rest of the week after tomorrow. */
  fromToday: opt(Type.Integer({ minimum: 0, maximum: 7 })),
});

/** Most days a `days` read covers: the longest page, a pay month a new payday has stretched. */
export const MAX_READ_DAYS = 62;

/**
 * One read: custom's value, series or rows, of any table of the app, over a period. A rows read sends at most `limit`
 * (24) and how many match (`count`). `days` is rows grouped by their day, at most `limit` a day (24) with how many each
 * day has, over at most MAX_READ_DAYS days.
 */
export const READ_KINDS = ["value", "series", "rows", "days"] as const;
export const Read = closed({
  table: opt(Key),
  kind: literals(READ_KINDS),
  aggregate: opt(literals(AGGREGATES)),
  field: opt(Key),
  groupBy: opt(closed({ field: Key, bucket: literals(BUCKETS) })),
  period: opt(ReadPeriod),
  filters: opt(Type.Array(closed({ field: Key, op: literals(FILTER_OPS), value: opt(Type.Union([Type.String({ maxLength: 120 }), Type.Number(), Type.Boolean()])) }), { maxItems: 4 })),
  /** `then`: a second field for rows the first ties, before the entry number (To-do's day, then its time). */
  sort: opt(closed({ field: Key, direction: literals(["asc", "desc"] as const), then: opt(Key) })),
  limit: opt(Type.Integer({ minimum: 1, maximum: 24 })),
  /** false: Home's batch (`?surface=home`) leaves it out, as nothing Home draws reads it (To-do's summary sets). */
  home: opt(Type.Boolean()),
});

/** `text`: which of a few named things is chosen, or null (To-do's Overdue or Upcoming set). */
export const STATE_TYPES = ["bool", "period", "date", "text"] as const;
export const StateDecl = closed({
  type: literals(STATE_TYPES),
  default: Type.Union([Type.Boolean(), Type.String({ maxLength: 20 }), Type.Null()]),
  shared: opt(Type.Boolean()),
});

/** What a pager pages through. `key` is absolute: a pay-month index, `YYYY-MM`, or the week's Monday. */
export const PAGE_BYS = ["payMonth", "month", "week"] as const;
export type PageBy = (typeof PAGE_BYS)[number];
const PageEnd = Type.Union([Type.Literal("first"), Type.Literal("current"), Type.Integer({ minimum: -24, maximum: 24 })]);
export const Pages = closed({ by: literals(PAGE_BYS), state: Name, from: PageEnd, to: PageEnd, onSwipe: Tap });

export const Summary = closed({ figure: Value, format: opt(FormatSchema), caption: Text(60), overIf: opt(Cond), overCaption: opt(Text(60)) });

// ---- engines -----------------------------------------------------------------------------------------------------------

/** How a value an engine sends is typed. `money` is ringgit on the wire, so a format can show it. */
export type ValueKind = "money" | "number" | "bool" | "text" | "date" | "list";

const TODAY_VALUES: Record<string, ValueKind> = {
  key: "number",
  firstMonth: "bool",
  moneyIn: "money",
  commitments: "money",
  keepPct: "number",
  keepAmount: "money",
  afterCommitments: "money",
  free: "money",
  perDay: "money",
  length: "number",
  daysLeft: "number",
  daysAfterToday: "number",
  pool: "money",
  limit: "money",
  left: "money",
  over: "bool",
  overBy: "money",
  leftShare: "number",
  spentBefore: "money",
  spentToday: "money",
  spent: "money",
  hasSpentToday: "bool",
  pastIt: "bool",
  cutDown: "bool",
  onTrack: "bool",
  overPlan: "money",
  overPlanShare: "number",
};

const PAY_MONTH_VALUES: Record<string, ValueKind> = {
  key: "number",
  natural: "date",
  from: "date",
  to: "date",
  length: "number",
  name: "text",
  year: "number",
  title: "text",
  short: "text",
  moneyIn: "money",
  moneyInShown: "money",
  commitments: "money",
  spent: "money",
  kept: "money",
  keptShown: "money",
  stillFree: "money",
  savings: "money",
  savingsEaten: "bool",
  keepPct: "number",
  keepAmount: "money",
  free: "money",
  perDay: "money",
  forecast: "money",
  spentPerDay: "money",
  days: "list",
  ended: "list",
  movedFrom: "date",
  movedNote: "text",
};

/** A day of `$page.days`, as `$item` reads it under a block that draws days. Its amounts are money. */
export const DAY_VALUES: Record<string, ValueKind> = { date: "date", spent: "money", when: "text", limit: "money", items: "list", last: "money", lastDate: "date" };

/**
 * The engine groups a card's `values` may name. `once` is computed for today; `perPage` for each page of the card's
 * pager. Every group of an engine is money: a card that names one is a money card (./check.ts).
 */
export const ENGINE_GROUPS: Record<string, { engine: string; since: number; perPage: boolean; values: Record<string, ValueKind> }> = {
  "money.today": { engine: "pay_month_money", since: 1, perPage: false, values: TODAY_VALUES },
  "money.payMonth": { engine: "pay_month_money", since: 1, perPage: true, values: PAY_MONTH_VALUES },
};

export const ENGINE_KINDS = [{ name: "pay_month_money", since: 1 }] as const;

/** Setup's step kinds and the change rows' `opens`, by when they arrived. */
export const STEP_KIND_SINCE: Record<string, number> = { money: 1, dayWheel: 1, list: 1, percent: 1, save: 6, summary: 1 };
export const OPENS_SINCE: Record<string, number> = { addMoney: 1, sources: 1 };
