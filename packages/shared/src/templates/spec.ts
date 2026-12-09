/**
 * A template's structure: the Blueprint an app build produces (../build/blueprint.ts), extended by only what an app
 * can have that a fresh build cannot: its colour palette (`color`, `themed`), designed views (`custom` components) and
 * a longer name (an app renamed after its build). Component order in the array is the page order (positions 0, 1, 2…).
 * Never any entries: a preview draws generated ones (sample.ts). The checks go through the validator seam
 * (../registry/validate.ts): the web passes its Ajv validator, as the build does.
 *
 * Checks, in two strengths:
 *  - errors: the spec cannot become a working app (bad shape, a config the registry refuses, a custom view whose
 *    queries point at nothing, more tables or fields than ../domain/limits.ts allows). Nothing with errors is saved,
 *    published or adopted.
 *  - warnings: what lintBlueprint would ask a fresh build to fix (a table without a form, say). An app someone has
 *    reshaped by hand may have these and still work, so they are reported, not enforced. Defaults have none.
 *
 * Spec v2 (docs/architecture/template-foundation.md section 1) adds optional closed keys: `specVersion: 2` and
 * `revision`, each table's `write`, `signedField` and `data`, and `engine`, `setup`, `change`, `layout` (with To-do's
 * `lists`, Home's `recent` and its apps page's `card`), `notify` (the notification rules, ../notify/rules.ts) and
 * `preview`.
 * No `specVersion` means today's one-click path, unchanged. A spec with `setup` or `engine` is only built by its setup
 * route, so toBlueprint throws on one.
 */
import { Type, type Static, type TSchema } from "@sinclair/typebox";
import { BlueprintSchema, lintBlueprint, type Blueprint } from "../build/blueprint";
import { APP_COLORS, WRITE_POLICIES } from "../domain/enums";
import { MAX_FIELDS_PER_TABLE, MAX_TABLES_PER_APP } from "../domain/limits";
import { BUILDER_TYPES, isComponentType, latestVersion, migrateConfig, type ComponentType } from "../registry/components";
import { lintCustom, type CustomConfig } from "../registry/custom";
import type { BlocksConfig } from "../registry/types/blocks";
import { checkBlocks, checkPage, minCatalogueOf, type CheckTable } from "../blocks/check";
import { validateAgainst, validateComponentConfig, validators, type Validator } from "../registry/validate";
import { CURRENCY_CODES } from "../money/currency";
import { checkNotify, HomeCardSchema, NotifySchema } from "../notify/rules";

const bp = BlueprintSchema.properties;

export const TEMPLATE_COMPONENT_TYPES: ComponentType[] = [...BUILDER_TYPES, "custom", "widget", "blocks"];

const literals = <T extends string>(values: readonly T[]) => Type.Union(values.map((v) => Type.Literal(v)));
const Key = Type.String({ minLength: 1, maxLength: 64, pattern: "^[a-z][a-z0-9_]*$" });
const Text = (maxLength: number) => Type.String({ minLength: 1, maxLength });
const closed = <T extends Record<string, TSchema>>(props: T) => Type.Object(props, { additionalProperties: false });
const opt = Type.Optional;

/** `$answers.salary`, `$answers.commitments.sum`, `$values.left`, `$engine.firstStart`; `$money` and `$now` are the phone's. */
const Ref = Type.String({ pattern: "^\\$(answers|values|engine|money|now)(\\.[A-Za-z][A-Za-z0-9_]*)+$" });
const Operand = Type.Union([Type.Number(), Ref]);
const Value = Type.Union([Type.String({ maxLength: 200 }), Type.Number(), Type.Boolean(), Type.Null()]);

/**
 * One line of a row's preview: what it reads, and a label. A field as Data shows it ("Food", "Task", a date as "25 Oct
 * 2026"); a day with its time (`when`: a to-do's "Today, 8 pm", "Overdue since 13 Nov" while it is still to do); a date
 * field's day alone (`logged`: a spend's "Today", "Yesterday", "Thu 5 Nov", with its year when it isn't this one); or
 * something about the row (`meta`: `table` the table it's in, "Work"; `added` "10 min ago"; `edited` when it last
 * changed; `added_by` "You" or "The app"; `saved_in` "To-do › Work", which only an older app's stored preview still
 * names).
 *
 * A field's line may take, from revision 9 (round 51, a to-do's priority; an older build shows the value alone):
 * `suffix`, words after the value ("High priority"); `or`, the choice a row without a value has ("normal"), which says
 * nothing (round 93: Normal priority has no label, nor has a to-do from before priority) as a badge, and under "View
 * info" reads as that choice ("Priority: Normal", round 97); and `strong`, the choice whose badge was drawn in the app's
 * ink (kept so stored specs stay valid; since board v110 every value badge is grey).
 *
 * A `when` may take `none` (round 97, "always have one badge present at all times only"): the words its badge says, in
 * the quiet ink, while there is no day ("No due date"); without it an undated row has no badge, as an older build has.
 */
const ViewRow = Type.Union([
  closed({ field: Key, label: opt(Text(40)), suffix: opt(Text(20)), or: opt(Key), strong: opt(Key) }),
  closed({ when: closed({ date: Key, time: opt(Key) }), label: Text(40), none: opt(Text(40)) }),
  closed({ logged: Key, label: Text(40) }),
  closed({ meta: literals(["saved_in", "added", "edited", "added_by", "table"] as const), label: Text(40) }),
]);

/**
 * A row's preview, read before its edit form (`poc.html` viewSheet, round 45, the same in every template; a white card
 * since round 81): the app's badge and Close on top; under them the values, never as label and value: the `title` with
 * a to-do's `tick` (its done field) or an entry's `amount` on its right, then `rows` as plain lines with no label (a
 * note), then `badges`, each only its words ("Food"; a `when` leads with its label, "Due today, 3 pm"; round 97: one
 * badge always). "View info", the foot's trailing end (round 97), folds `more`, each "Label: words" ("Last edited: 5 hr
 * ago"); in the editor its badges and View info's lines change their values. A table with none opens straight to its
 * form, as an older build does.
 */
const RowView = closed({
  title: Key,
  amount: opt(Key),
  tick: opt(Key),
  rows: Type.Array(ViewRow, { maxItems: 4 }),
  badges: opt(Type.Array(ViewRow, { maxItems: 4 })),
  more: Type.Array(ViewRow, { maxItems: 6 }),
});

/** The most letters a template's note takes (round 44, `board-v60` `.note-field`). */
export const NOTE_MAX = 400;

/**
 * How Data lists a table, and its add sheet: words beside what they label. A `when` column is a date with its time, as
 * one cell ("15 November, 8 pm"). `view` is a row's preview (v70).
 */
const CollectionData = closed({
  sort: Type.Array(closed({ by: Key, dir: literals(["asc", "desc"] as const) }), { maxItems: 4 }),
  columns: Type.Array(
    Type.Union([
      // `or` (revision 9): the choice a row without a value has (a to-do from before priority is Normal); round 93: that
      // choice shows as an empty cell, as no value does.
      closed({ field: Key, label: opt(Text(40)), or: opt(Key) }),
      closed({ meta: literals(["added_by"] as const), label: opt(Text(40)) }),
      closed({ computed: literals(["on", "until", "shown_from"] as const), label: opt(Text(40)) }),
      closed({ when: closed({ date: Key, time: opt(Key) }), label: opt(Text(40)) }),
    ]),
    { minItems: 1, maxItems: 8 },
  ),
  add: opt(
    closed({
      title: Text(40),
      editTitle: Text(40),
      fields: Type.Array(
        closed({
          field: Key,
          label: opt(Text(40)),
          placeholder: opt(Text(40)),
          default: opt(Type.Union([Type.String({ maxLength: 40 }), Type.Number()])),
          min: opt(Type.Number()),
          /** An amount's highest, a date's latest ("today"), or how many letters a text field takes. */
          max: opt(Type.Union([Type.Number(), Type.Literal("today")])),
          int: opt(Type.Boolean()),
          /** What the form says under a text field left empty: "Say what it is." An older build says its own words. */
          empty: opt(Text(60)),
          /**
           * A text field of several lines (a note), growing to this many as it's typed in; it may be left empty. An older
           * build draws it as one line it asks to be filled.
           */
          lines: opt(Type.Integer({ minimum: 2, maximum: 8 })),
        }),
        { minItems: 1, maxItems: 8 },
      ),
    }),
  ),
  lockedAction: opt(Type.Literal("change")),
  view: opt(RowView),
});

/** How Data lists one table, as `apps.config.data` keeps it. */
export type TableData = Static<typeof CollectionData>;
/** A row's preview, as a table's `data.view` says it. */
export type TableView = Static<typeof RowView>;
/** One line of a row's preview. */
export type TableViewRow = TableView["rows"][number];

/** A table in a spec: the Blueprint's, plus the rules only a template sets. BlueprintSchema itself stays closed. */
const SpecCollection = closed({
  ...bp.collections.items.properties,
  write: opt(literals(WRITE_POLICIES)),
  signedField: opt(Key),
  data: opt(CollectionData),
});

/**
 * The engine's own table names, and the columns src/lib/money/store.ts reads from each. The Plan's is its amount saved
 * each pay month (revision 10); an app from before also keeps its `keep` share, which the store reads until upgraded.
 */
export const ENGINE_COLUMNS = {
  spending: ["amount"],
  moneyIn: ["source", "amount", "date"],
  commitments: ["what", "amount", "day", "from", "until"],
  plan: ["from", "save"],
} as const;

const EngineSchema = closed({
  kind: Type.Literal("pay_month_money"),
  tables: closed({ spending: Key, moneyIn: Key, commitments: Key, plan: Key }),
  period: closed({ naming: Type.Literal("ends_in") }),
  repeats: Type.Array(
    closed({
      name: Text(40),
      amount: Operand,
      day: Type.Union([Type.Integer({ minimum: 1, maximum: 31 }), Type.Literal("last"), Ref]),
      startsPayMonth: Type.Boolean(),
    }),
    { minItems: 1, maxItems: 4 },
  ),
});

/** What a step says differently in "Change your numbers". */
const StepChange = closed({ title: opt(Text(120)), sub: opt(Text(160)), hint: opt(Text(160)), tallyFrom: opt(Ref), firstLabel: opt(Text(40)), allowShort: opt(Type.Boolean()) });
const asked = { id: Key, title: Text(120), sub: opt(Text(160)), hint: opt(Text(160)), change: opt(StepChange) };

/** The step kinds: screens the apps ship. Their content is config. */
export const STEP_KINDS = ["money", "dayWheel", "list", "percent", "save", "summary"] as const;
export type StepKind = (typeof STEP_KINDS)[number];

const StepSchema = Type.Union([
  closed({
    ...asked,
    kind: Type.Literal("money"),
    answer: Key,
    min: Type.Number({ minimum: 0 }),
    max: Type.Number({ exclusiveMinimum: 0 }),
    /** The app's currency, picked under the amount (`poc.html` v88 round 64): its answer, the codes offered, the one first picked. */
    currency: opt(closed({ answer: Key, choices: Type.Array(literals(CURRENCY_CODES), { minItems: 1, maxItems: CURRENCY_CODES.length }), default: literals(CURRENCY_CODES) })),
  }),
  closed({ ...asked, kind: Type.Literal("dayWheel"), answer: Key }),
  closed({
    ...asked,
    kind: Type.Literal("list"),
    answer: Key,
    columns: Type.Array(Key, { minItems: 1, maxItems: 6 }),
    tally: opt(closed({ from: Ref, firstLabel: Text(40), label: Text(40), shortLabel: Text(40) })),
  }),
  closed({
    ...asked,
    kind: Type.Literal("percent"),
    answer: Key,
    options: Type.Array(Type.Integer({ minimum: 0, maximum: 100 }), { minItems: 1, maxItems: 6 }),
    default: Type.Integer({ minimum: 0, maximum: 100 }),
    labels: opt(Type.Array(Text(20), { minItems: 2, maxItems: 2 })),
  }),
  /**
   * Revision 10 (board SCREENS.save, the founder's savings model): how much to save each month, an amount from what is
   * left after commitments (`left`, a reference), picked from ready amounts, each `shares` of it rounded to its leading
   * digit (RM 1,270: 100, 300, 500, 800), or typed as another; a live line under it says its share and what is left to
   * spend. Never a percentage to pick.
   */
  closed({
    ...asked,
    kind: Type.Literal("save"),
    answer: Key,
    left: Ref,
    shares: Type.Array(Type.Number({ exclusiveMinimum: 0, maximum: 1 }), { minItems: 1, maxItems: 6 }),
  }),
  closed({
    id: Key,
    kind: Type.Literal("summary"),
    lead: Text(60),
    figure: Ref,
    unit: opt(Text(60)),
    cta: Text(24),
    /**
     * The tally's rows. A row with a `tone` is a part of the month's bar (`poc.html` v69 "Your numbers": Commitments,
     * Savings, Spending), drawn with its key under it.
     */
    rows: Type.Array(
      closed({ label: Text(40), value: Operand, minus: opt(Type.Boolean()), total: opt(Type.Boolean()), tone: opt(literals(["commit", "save", "spend"] as const)) }),
      { maxItems: 8 },
    ),
    /** The screen's heading ("Your numbers"); with none, the figure leads it. */
    title: opt(Text(60)),
    /** The toned rows' card: its title ("Each month") and the bracket over the whole bar ("Salary {answers.salary|rm}"). */
    bar: opt(closed({ title: Text(40), over: Text(60) })),
    /**
     * The pay month in words: what it has ("This **{money.month}** has **{money.days|days}**."), its dates, and `calc`,
     * the sum under them. Since board v127 (round 95: the "÷ days" line went) the app doesn't draw `calc`, but builds
     * before it draw it unconditionally, so it stays required.
     */
    month: opt(closed({ say: Text(120), sub: Text(60), calc: Text(120) })),
    change: opt(StepChange),
  }),
]);

/** custom's operations (../registry/custom.ts), for setup's values and checks. */
export const VALUE_OPS = ["add", "sub", "mul", "div", "min", "max"] as const;
export const CHECK_OPS = ["gt", "gte", "lt", "lte", "eq", "neq"] as const;

const SetupSchema = closed({
  values: opt(Type.Record(Key, closed({ op: literals(VALUE_OPS), a: Operand, b: Operand }))),
  checks: opt(Type.Array(closed({ value: Operand, op: literals(CHECK_OPS), than: Type.Number(), step: Key, message: opt(Text(160)) }), { maxItems: 8 })),
  writes: opt(
    Type.Array(
      Type.Union([closed({ table: Key, rows: Ref, with: opt(Type.Record(Key, Value)) }), closed({ table: Key, row: Type.Record(Key, Value) })]),
      { maxItems: 8 },
    ),
  ),
  steps: Type.Array(StepSchema, { minItems: 1, maxItems: 12 }),
});

const ChangeSchema = closed({
  rows: Type.Array(
    closed({ title: Text(60), sub: opt(Text(120)), opens: opt(literals(["addMoney", "sources"] as const)), path: opt(Type.Array(Key, { minItems: 1, maxItems: 4 })) }),
    { minItems: 1, maxItems: 8 },
  ),
});

const LayoutSchema = closed({
  /** The app's structure is the template's: no column edits, no card removal or reorder, no Customise, no export. */
  fixed: opt(Type.Boolean()),
  /**
   * Open tables a person keeps as lists of one thing, in their order, such as To-do's Work and Personal: the drawer
   * offers to move a row between them (records/move.ts), and Home's `recent` reads them all.
   */
  lists: opt(Type.Array(Key, { minItems: 2, maxItems: 4 })),
  home: opt(
    closed({
      /**
       * Home's paper as one list of every row of `lists`, newest added first, under `heading`: each its `title`, how
       * long ago it was added, when it's `due` with its `time`, struck through once `done`. An older build reads
       * `entries` instead.
       */
      recent: opt(closed({ heading: Text(40), title: Key, due: Key, time: opt(Key), done: opt(Key) })),
      /** The app on Home's apps page: one figure, its caption and a pill (../notify/rules.ts HomeCardSchema). */
      card: opt(HomeCardSchema),
      entries: opt(
        closed({
          table: Key,
          title: Key,
          /** The first non-empty wins, formatted by its field's unit; an empty one draws nothing. */
          value: Type.Array(closed({ field: Key, prefix: opt(Text(20)) }), { minItems: 1, maxItems: 3 }),
          /** The row's date field, or `added` for when it was added. */
          day: Key,
        }),
      ),
    }),
  ),
  page: opt(closed({ views: Type.Array(literals(["overview", "data"] as const), { minItems: 1, maxItems: 2 }) })),
});

/**
 * A template page's own sample: its day, the engine's facts, and a table's rows by key in place of the made-up ones, so
 * a card reading a table agrees with the figures the engine works out. `added` is when each of a table's `records` was
 * added, in their order, for what reads it (Home's Recently added); without it a row's time is made up.
 */
const PreviewSchema = closed({
  today: Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" }),
  facts: opt(Type.Unknown()),
  records: opt(Type.Record(Type.String(), Type.Array(Type.Record(Type.String(), Type.Unknown())))),
  added: opt(Type.Record(Type.String(), Type.Array(Type.String({ format: "date-time" })))),
});

export const TemplateSpecSchema = Type.Object(
  {
    specVersion: opt(Type.Literal(2)),
    /** Which edit of the template an app was made from (apps.template_revision). */
    revision: opt(Type.Integer({ minimum: 1 })),
    app: Type.Object(
      {
        /** Up to 30 like a renamed app (a build names it in 24). */
        name: Type.String({ minLength: 1, maxLength: 30 }),
        /** The adopted app's slug, suffixed when the adopter already has one. */
        slug: bp.app.properties.slug,
        description: bp.app.properties.description,
        icon: bp.app.properties.icon,
        iconColor: bp.app.properties.iconColor,
        /** The palette (the web's src/lib/themes.ts); null or absent = plain. */
        color: Type.Optional(Type.Union([...APP_COLORS.map((c) => Type.Literal(c)), Type.Null()])),
        /** Whether the palette colours the app's own pages (apps.themed). Default true. */
        themed: Type.Optional(Type.Boolean()),
      },
      { additionalProperties: false },
    ),
    collections: Type.Array(SpecCollection, { minItems: 1, maxItems: 8 }),
    engine: opt(EngineSchema),
    setup: opt(SetupSchema),
    change: opt(ChangeSchema),
    layout: opt(LayoutSchema),
    /** The notification rules: what Home's list holds and what Notifications stores (docs/architecture/notifications.md). */
    notify: opt(NotifySchema),
    preview: opt(PreviewSchema),
    components: Type.Array(
      Type.Object(
        {
          type: Type.Union(TEMPLATE_COMPONENT_TYPES.map((x) => Type.Literal(x))),
          version: Type.Integer({ minimum: 1 }),
          title: Type.String({ minLength: 1, maxLength: 60 }),
          config: Type.Object({}, { additionalProperties: true }),
        },
        { additionalProperties: false },
      ),
      { minItems: 1, maxItems: 40 },
    ),
  },
  { additionalProperties: false },
);

export type TemplateSpec = Static<typeof TemplateSpecSchema>;
export type TemplateCollection = TemplateSpec["collections"][number];
export type TemplateField = TemplateCollection["fields"][number];
export type TemplateComponent = TemplateSpec["components"][number];
export type TemplateEngine = NonNullable<TemplateSpec["engine"]>;
export type TemplateSetup = NonNullable<TemplateSpec["setup"]>;
export type SetupStep = TemplateSetup["steps"][number];
export type TemplateLayout = NonNullable<TemplateSpec["layout"]>;

export type SpecCheck = { ok: true; spec: TemplateSpec; warnings: string[] } | { ok: false; errors: string[]; warnings: string[] };

/** Only setup builds a spec with `setup` or `engine`: its tables, rules and first rows come from the answers. */
export const needsSetup = (spec: Pick<TemplateSpec, "setup" | "engine">): boolean => Boolean(spec.setup || spec.engine);

/** The spec as the Blueprint applyBlueprint inserts (custom components included: the insert does not care). */
export function toBlueprint(spec: TemplateSpec): Blueprint {
  if (needsSetup(spec)) throw new Error(`${spec.app.name} is set up through its setup steps, not built from a blueprint`);
  return blueprintOf(spec);
}

/** The Blueprint part of a spec, with the spec-only keys of its tables left out. Setup builds from it; toBlueprint guards it. */
export function blueprintOf(spec: TemplateSpec): Blueprint {
  const { name, slug, description, icon, iconColor } = spec.app;
  return {
    app: { name, slug, description, ...(icon ? { icon } : {}), ...(iconColor ? { iconColor } : {}) },
    collections: spec.collections.map(({ write, signedField, data, ...c }) => c),
    components: spec.components,
  };
}

/** Every string under `value` that is `$answers.<answer>`, replaced by `fill(answer)`. Everything else is copied. */
export function mapAnswerRefs(value: unknown, fill: (answer: string) => unknown): unknown {
  if (typeof value === "string") {
    const m = /^\$answers\.([A-Za-z][A-Za-z0-9_]*)$/.exec(value);
    return m ? fill(m[1]) : value;
  }
  if (Array.isArray(value)) return value.map((v) => mapAnswerRefs(v, fill));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapAnswerRefs(v, fill)]));
  return value;
}

/**
 * Each component's config brought up to its type's latest version, before anything checks the version. A stored
 * template must stay adoptable after a component's version goes up. A component with no way up is left as it was, for
 * the version check to name.
 */
export function migrateSpecComponents(
  spec: TemplateSpec,
  latest: (type: ComponentType) => number = latestVersion,
  migrate: (type: ComponentType, from: number, config: Record<string, unknown>) => { version: number; config: Record<string, unknown> } = migrateConfig,
): TemplateSpec {
  if (!Array.isArray(spec?.components)) return spec;
  return {
    ...spec,
    components: spec.components.map((comp) => {
      if (!isComponentType(comp.type) || !Number.isInteger(comp.version) || comp.version < 1 || comp.version >= latest(comp.type)) return comp;
      try {
        const up = migrate(comp.type, comp.version, comp.config);
        return { ...comp, version: up.version, config: up.config };
      } catch {
        return comp;
      }
    }),
  };
}

/** Errors and warnings (see the header) for anything claiming to be a spec. `v` checks shape and configs (default: the seam's strict validator). */
export function checkTemplateSpec(value: unknown, v: Validator = validators().strict): SpecCheck {
  const shape = validateAgainst<TemplateSpec>(TemplateSpecSchema, value, v);
  if (!shape.ok) return { ok: false, errors: shape.errors.map((e) => `spec${e}`), warnings: [] };
  const spec = migrateSpecComponents(shape.value);
  const errors: string[] = [];
  // The product limits (../domain/limits.ts) are errors, not warnings: the adopted app could not be built past them.
  if (spec.collections.length > MAX_TABLES_PER_APP) errors.push(`an app can have at most ${MAX_TABLES_PER_APP} tables (this has ${spec.collections.length})`);
  for (const c of spec.collections) {
    if (c.fields.length > MAX_FIELDS_PER_TABLE) errors.push(`collection ${c.key}: a table can have at most ${MAX_FIELDS_PER_TABLE} fields (this has ${c.fields.length})`);
  }
  errors.push(...checkV2(spec));
  // A config may say `$answers.x`, filled in at adoption: it is checked with the step's least answer.
  const answers = answerSteps(spec.setup);
  const byKey = new Map(spec.collections.map((c) => [c.key, c]));
  const tables = new Map<string, CheckTable>(spec.collections.map((c) => [c.key, { fields: c.fields, write: c.write }]));
  const components = spec.components.map((comp, i) => {
    const where = `components[${i}] (${comp.type})`;
    const config = mapAnswerRefs(comp.config, (answer) => {
      const least = leastAnswer(answers.get(answer));
      if (least === undefined) errors.push(`${where}: $answers.${answer} is not a setup answer that holds one value`);
      return least;
    }) as Record<string, unknown>;
    return { ...comp, config };
  });
  components.forEach((comp, i) => {
    const where = `components[${i}] (${comp.type})`;
    const latest = latestVersion(comp.type as ComponentType);
    if (comp.version !== latest) return void errors.push(`${where}: version must be ${latest}`);
    const cfg = validateComponentConfig(comp.type, comp.version, comp.config, v);
    if (!cfg.ok) return void errors.push(...cfg.errors.map((e) => `${where}.config${e}`));
    const key = (comp.config as { collection?: string }).collection;
    const col = key ? byKey.get(key) : undefined;
    if (!col) return void errors.push(`${where}: unknown collection ${key}`);
    if (comp.type === "custom") errors.push(...lintCustom(comp.config as CustomConfig, col.fields).map((e) => `${where}: ${e}`));
    if (comp.type === "blocks") errors.push(...checkBlocks(comp.config as BlocksConfig, { tables, engine: spec.engine }).map((e) => `${where}: ${e}`));
  });
  errors.push(...checkPage(components).map((e) => `components: ${e}`));
  // lintBlueprint over the build-able part: its rules are a fresh build's, so they warn here. Tables keep `write`, so
  // a locked one needs no form.
  const builder = { ...blueprintOf(spec), collections: spec.collections, components: components.filter((c) => c.type !== "custom" && c.type !== "blocks") } as Blueprint;
  const warnings = lintBlueprint(builder, (type, version, config) => validateComponentConfig(type, version, config, v));
  return errors.length ? { ok: false, errors, warnings } : { ok: true, spec, warnings };
}

// ---- v2 ----------------------------------------------------------------------------------------------------------------

type AnswerStep = Extract<SetupStep, { answer: string }>;

/** Each setup answer's step, by the answer's name. */
function answerSteps(setup: TemplateSpec["setup"]): Map<string, AnswerStep> {
  return new Map((setup?.steps ?? []).flatMap((s) => ("answer" in s ? [[s.answer, s] as const] : [])));
}

/** The least answer a step takes: what a config holding it is checked with. Undefined for a list or no step. */
function leastAnswer(step: AnswerStep | undefined): number | undefined {
  if (!step) return undefined;
  if (step.kind === "money") return step.min;
  if (step.kind === "percent") return step.default;
  if (step.kind === "save") return 0;
  if (step.kind === "dayWheel") return 1;
  return undefined;
}

const V2_KEYS = ["revision", "engine", "setup", "change", "layout", "notify", "preview"] as const;

/** What the schema can't say about the v2 keys: every name points at something, and a locked table has its engine. */
function checkV2(spec: TemplateSpec): string[] {
  const errors: string[] = [];
  const v2 = [...V2_KEYS.filter((k) => spec[k] !== undefined), ...spec.collections.flatMap((c) => (["write", "signedField", "data"] as const).filter((k) => c[k] !== undefined).map((k) => `collection ${c.key}'s ${k}`))];
  if (!spec.specVersion) return v2.length ? [`specVersion 2 is needed for ${v2.join(", ")}`] : [];

  const byKey = new Map(spec.collections.map((c) => [c.key, c]));
  const fieldOf = (table: string, field: string) => byKey.get(table)?.fields.find((f) => f.key === field);
  for (const c of spec.collections) {
    if (c.write === "locked" && !spec.engine) errors.push(`collection ${c.key}: a locked table needs an engine, as only its commands write one`);
    if (c.signedField && !["currency", "number"].includes(fieldOf(c.key, c.signedField)?.type ?? "")) errors.push(`collection ${c.key}: signedField ${c.signedField} is not a currency or number field`);
    /** A choice a column or a preview line names (`or`, `strong`) must be one of its select field's. */
    const choiceOf = (key: string, value: string | undefined, what: string) => {
      if (value === undefined) return;
      const choices = fieldOf(c.key, key)?.options?.choices ?? [];
      if (!choices.some((ch) => ch.value === value)) errors.push(`collection ${c.key}: data ${what} ${value} is not a choice of ${key}`);
    };
    for (const col of c.data?.columns ?? []) {
      if ("field" in col && !fieldOf(c.key, col.field)) errors.push(`collection ${c.key}: data column ${col.field} is not a field`);
      if ("field" in col) choiceOf(col.field, col.or, "column or");
      if (!("when" in col)) continue;
      if (fieldOf(c.key, col.when.date)?.type !== "date") errors.push(`collection ${c.key}: data column when.date ${col.when.date} is not a date field`);
      if (col.when.time && !fieldOf(c.key, col.when.time)) errors.push(`collection ${c.key}: data column when.time ${col.when.time} is not a field`);
    }
    for (const s of c.data?.sort ?? []) if (s.by !== "entry" && !fieldOf(c.key, s.by)) errors.push(`collection ${c.key}: data sorts by ${s.by}, not a field`);
    for (const f of c.data?.add?.fields ?? []) if (!fieldOf(c.key, f.field)) errors.push(`collection ${c.key}: data add field ${f.field} is not a field`);
    const view = c.data?.view;
    if (view) {
      const want = (key: string, types: readonly string[] | null, what: string) => {
        const type = fieldOf(c.key, key)?.type;
        if (!type || (types && !types.includes(type))) errors.push(`collection ${c.key}: data view ${what} ${key} is not a ${types ? `${types.join(" or ")} ` : ""}field`);
      };
      want(view.title, null, "title");
      if (view.amount) want(view.amount, ["currency", "number"], "amount");
      if (view.tick) want(view.tick, ["boolean"], "tick");
      for (const r of [...view.rows, ...(view.badges ?? []), ...view.more]) {
        if ("field" in r) {
          want(r.field, null, "row");
          choiceOf(r.field, r.or, "view or");
          choiceOf(r.field, r.strong, "view strong");
        }
        if ("logged" in r) want(r.logged, ["date"], "row");
        if ("when" in r) {
          want(r.when.date, ["date"], "row when.date");
          if (r.when.time) want(r.when.time, null, "row when.time");
        }
      }
    }
  }

  const answers = answerSteps(spec.setup);
  const values = new Set(Object.keys(spec.setup?.values ?? {}));
  /** A ref the server works out: an answer (`.sum` of a list), a value, or the engine's first start. */
  const refProblem = (ref: unknown, where: string, as: "one" | "list" = "one"): string | null => {
    if (typeof ref !== "string" || !ref.startsWith("$")) return null;
    const [, root, name, more] = /^\$(\w+)\.(\w+)(?:\.(\w+))?$/.exec(ref) ?? [];
    if (root === "answers") {
      const step = answers.get(name);
      if (!step) return `${where}: ${ref} is not a setup answer`;
      if (as === "list") return step.kind === "list" && !more ? null : `${where}: ${ref} is not a list`;
      if (step.kind === "list") return more === "sum" ? null : `${where}: ${ref} is a list; use ${ref}.sum`;
      return more ? `${where}: ${ref} is not a setup answer` : null;
    }
    if (as === "list") return `${where}: ${ref} is not a list`;
    if (root === "values") return values.has(name) && !more ? null : `${where}: ${ref} is not a setup value`;
    if (root === "engine") return !spec.engine ? `${where}: ${ref} needs an engine` : name === "firstStart" && !more ? null : `${where}: ${ref} is not something the engine gives`;
    return `${where}: ${ref} is worked out on the phone, not here`;
  };
  const push = (problem: string | null) => void (problem && errors.push(problem));

  if (spec.engine) {
    const e = spec.engine;
    if (!spec.setup) errors.push("engine needs setup: its first figures come from the answers");
    for (const [name, key] of Object.entries(e.tables) as [keyof typeof ENGINE_COLUMNS, string][]) {
      if (!byKey.has(key)) {
        errors.push(`engine.tables.${name}: unknown collection ${key}`);
        continue;
      }
      for (const column of ENGINE_COLUMNS[name]) if (!fieldOf(key, column)) errors.push(`engine.tables.${name}: needs a ${column} field`);
    }
    if (new Set(Object.values(e.tables)).size !== Object.keys(e.tables).length) errors.push("engine.tables: each table is one of the app's own");
    if (e.repeats.filter((r) => r.startsPayMonth).length !== 1) errors.push("engine.repeats: exactly one starts the pay month");
    e.repeats.forEach((r, i) => {
      push(refProblem(r.amount, `engine.repeats[${i}].amount`));
      push(refProblem(r.day, `engine.repeats[${i}].day`));
      if (typeof r.day === "string" && r.day.startsWith("$answers.") && answers.get(r.day.slice(9))?.kind !== "dayWheel") errors.push(`engine.repeats[${i}].day: ${r.day} is not a day`);
    });
  }

  if (spec.setup) {
    const s = spec.setup;
    const ids = new Set<string>();
    const seenAnswers = new Set<string>();
    for (const step of s.steps) {
      if (ids.has(step.id)) errors.push(`setup: step id ${step.id} is used twice`);
      ids.add(step.id);
      if ("answer" in step) {
        if (seenAnswers.has(step.answer)) errors.push(`setup: answer ${step.answer} is asked twice`);
        seenAnswers.add(step.answer);
      }
      if (step.kind === "money" && step.min > step.max) errors.push(`setup step ${step.id}: min is above max`);
      if (step.kind === "money" && step.currency && !step.currency.choices.includes(step.currency.default)) errors.push(`setup step ${step.id}: currency.default is not one of its choices`);
      if (step.kind === "percent" && !step.options.includes(step.default)) errors.push(`setup step ${step.id}: default is not one of its options`);
      if (step.kind === "list" && step.tally) push(refProblem(step.tally.from, `setup step ${step.id}: tally.from`));
    }
    // A value may use the ones before it.
    const before = new Set<string>();
    for (const [name, value] of Object.entries(s.values ?? {})) {
      for (const operand of [value.a, value.b]) {
        if (typeof operand === "string" && operand.startsWith("$values.") && !before.has(operand.slice(8))) errors.push(`setup.values.${name}: ${operand} must come before it`);
        else push(refProblem(operand, `setup.values.${name}`));
      }
      before.add(name);
    }
    (s.checks ?? []).forEach((c, i) => {
      push(refProblem(c.value, `setup.checks[${i}]`));
      if (!ids.has(c.step)) errors.push(`setup.checks[${i}]: unknown step ${c.step}`);
    });
    (s.writes ?? []).forEach((w, i) => {
      const where = `setup.writes[${i}]`;
      if (!byKey.has(w.table)) return void errors.push(`${where}: unknown collection ${w.table}`);
      const fields = "rows" in w ? { ...Object.fromEntries(columnsOf(answers.get(w.rows.slice(9))).map((c) => [c, null])), ...(w.with ?? {}) } : w.row;
      if ("rows" in w) push(refProblem(w.rows, where, "list"));
      for (const [field, value] of Object.entries(fields)) {
        if (!fieldOf(w.table, field)) errors.push(`${where}: ${field} is not a field of ${w.table}`);
        push(refProblem(value, `${where}.${field}`));
      }
    });
  }

  const lists = spec.layout?.lists ?? [];
  if (new Set(lists).size !== lists.length) errors.push("layout.lists: each table once");
  for (const key of lists) {
    if (!byKey.has(key)) errors.push(`layout.lists: unknown collection ${key}`);
    else if (byKey.get(key)!.write === "locked") errors.push(`layout.lists: ${key} is locked, and a row moves only between open tables`);
  }
  const recent = spec.layout?.home?.recent;
  if (recent) {
    if (!lists.length) errors.push("layout.home.recent: it reads the tables of layout.lists, and there are none");
    for (const key of lists.filter((k) => byKey.has(k))) {
      const at = `layout.home.recent: ${key}`;
      for (const field of [recent.title, recent.time]) if (field && !fieldOf(key, field)) errors.push(`${at} has no field ${field}`);
      if (fieldOf(key, recent.due)?.type !== "date") errors.push(`${at}'s ${recent.due} is not a date field`);
      if (recent.done && fieldOf(key, recent.done)?.type !== "boolean") errors.push(`${at}'s ${recent.done} is not a yes or no field`);
    }
  }
  // The shared validator doesn't walk a record's values, so its times are checked here as well.
  for (const [key, times] of Object.entries(spec.preview?.added ?? {})) {
    if ((spec.preview?.records?.[key]?.length ?? 0) !== times.length) errors.push(`preview.added.${key}: one time for each of preview.records.${key}`);
    times.forEach((at, i) => Number.isNaN(Date.parse(at)) && errors.push(`preview.added.${key}[${i}]: ${at} is not a time`));
  }

  const entries = spec.layout?.home?.entries;
  if (entries) {
    if (!byKey.has(entries.table)) errors.push(`layout.home.entries: unknown collection ${entries.table}`);
    else {
      for (const field of [entries.title, ...entries.value.map((x) => x.field)]) if (!fieldOf(entries.table, field)) errors.push(`layout.home.entries: ${field} is not a field of ${entries.table}`);
      const day = fieldOf(entries.table, entries.day);
      if (entries.day !== "added" && day?.type !== "date" && day?.type !== "datetime") errors.push(`layout.home.entries: day is a date field or "added"`);
    }
  }
  for (const [i, row] of (spec.change?.rows ?? []).entries()) {
    for (const id of row.path ?? []) if (id !== "when" && !spec.setup?.steps.some((s) => s.id === id)) errors.push(`change.rows[${i}]: unknown step ${id}`);
  }
  errors.push(...checkNotify(spec.notify, spec.layout?.home?.card, { tables: new Map(spec.collections.map((c) => [c.key, c])), engine: !!spec.engine }));
  return errors;
}

/** A list step's columns; none for anything else. */
const columnsOf = (step: AnswerStep | undefined): string[] => (step?.kind === "list" ? step.columns : []);

// ---- what an app keeps of its template -----------------------------------------------------------------------------

/**
 * What an app made from the spec keeps of it in `apps.config`, frozen then: `engine`, `setup`, `change`, `layout`,
 * `notify`, each table's `data` and the catalogue its flows need (`minCatalogue`, when above 0). Null when it has none.
 */
export function appConfigOf(spec: TemplateSpec): Record<string, unknown> | null {
  const data = Object.fromEntries(spec.collections.flatMap((c) => (c.data ? [[c.key, c.data] as const] : [])));
  const minCatalogue = minCatalogueOf(spec);
  const config: Record<string, unknown> = {
    ...(minCatalogue > 0 ? { minCatalogue } : {}),
    ...(spec.engine ? { engine: spec.engine } : {}),
    ...(spec.setup ? { setup: spec.setup } : {}),
    ...(spec.change ? { change: spec.change } : {}),
    ...(spec.layout ? { layout: spec.layout } : {}),
    ...(spec.notify ? { notify: spec.notify } : {}),
    ...(Object.keys(data).length ? { data } : {}),
  };
  return Object.keys(config).length ? config : null;
}

/** Each table's rules, by key: `layout.fixed` locks every table's columns, and a locked table's too. */
export function tableRulesOf(spec: TemplateSpec): Record<string, { writePolicy: "open" | "locked"; schemaLocked: boolean; signedFieldKey: string | null }> {
  const fixed = spec.layout?.fixed === true;
  return Object.fromEntries(
    spec.collections.map((c) => [c.key, { writePolicy: c.write ?? "open", schemaLocked: fixed || c.write === "locked", signedFieldKey: c.signedField ?? null }]),
  );
}

/** Whether an app's `apps.config` says its structure is its template's. */
export const isLayoutFixed = (config: unknown): boolean => (config as { layout?: { fixed?: unknown } } | null)?.layout?.fixed === true;

/** Refused on an app whose layout is its template's: its views, cards and their order. */
export const LAYOUT_FIXED_REASON = "This app's template sets its layout, so it can't change.";
/** Refused when an app whose layout is its template's would be exported or saved as a template. */
export const LAYOUT_FIXED_EXPORT_REASON = "This app's template can't be saved as a new template.";
/** `/adopt` and a build on a template that only setup builds, for the phone and for the web (decision 1). */
export const SETUP_NEEDED_APP_REASON = "Update Storelah to start this template";
export const SETUP_NEEDED_WEB_REASON = "Set this up in the Storelah app";
