/**
 * The three checks on `blocks` cards (docs/architecture/template-foundation.md section 2, "Validation"):
 *
 *  - checkTree(config): the card's own shape. Every node against its block's closed schema, walked by code because the
 *    shared validator has no recursive keyword; every action, condition, read and state; the budgets (80 nodes, depth
 *    8, 16 reads, 24 rows). Runs on read too, through validateComponentConfig, which gets no tables.
 *  - checkBlocks(config, ctx): what it points at. Every table, field, engine value, read, state, node id and sheet
 *    resolves, and the money rule holds: a card whose `values` name an engine group does no arithmetic over money
 *    values, writes no figures of its own in its words, and reads pay months only.
 *  - checkPage(components): across a page. Keys are unique, scroll targets resolve, and a shared state has one type.
 *
 * checkBlocks and checkPage run at seed, adoption and any edit. All three return readable problems; empty when sound.
 */
import type { TSchema } from "@sinclair/typebox";
import { validateAgainst } from "../registry/validate";
import type { BlocksConfig } from "../registry/types/blocks";
import {
  actionEntry,
  blockEntry,
  Cond,
  DAY_VALUES,
  ENGINE_GROUPS,
  ENGINE_KINDS,
  MAX_READ_DAYS,
  LIST_TAP_KEYS,
  NESTED_TAP_KEYS,
  OPENS_SINCE,
  READ_KINDS,
  SHEETS,
  STEP_KIND_SINCE,
  Read,
  REF_PATTERN,
  StateDecl,
  TAP_KEYS,
  type BlockEntry,
  type PageBy,
  type ValueKind,
} from "./catalogue";
import { holesOf, parseRef } from "./bind";

export const MAX_NODES = 80;
export const MAX_DEPTH = 8;
/** To-do's week reads 14: its two lists' days, what's left, and two reads a set for its summary's four sets and what's ahead. */
export const MAX_READS = 16;

type Node = { b: string; id: string; kids?: unknown[]; fallback?: unknown; [k: string]: unknown };
type Visit = { node: Node; entry: BlockEntry | undefined; where: string; depth: number; iterating: boolean };

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const NAME = /^[A-Za-z][A-Za-z0-9_]*$/;
const REF = new RegExp(REF_PATTERN);

/** Each node of the tree with where it is, fallbacks included, depth first. Stops below the depth budget. */
function nodesOf(tree: unknown): Visit[] {
  const out: Visit[] = [];
  const walk = (value: unknown, where: string, depth: number, iterating: boolean) => {
    if (!isObject(value) || typeof value.b !== "string") return void out.push({ node: value as Node, entry: undefined, where, depth, iterating });
    const node = value as Node;
    const entry = blockEntry(node.b);
    out.push({ node, entry, where, depth, iterating });
    if (depth >= MAX_DEPTH) return;
    const under = iterating || Boolean(entry?.iterates);
    if (Array.isArray(node.kids)) node.kids.forEach((k, i) => walk(k, `${where}.kids[${i}]`, depth + 1, under));
    if (node.fallback !== undefined) walk(node.fallback, `${where}.fallback`, depth + 1, iterating);
  };
  walk(tree, "tree", 1, false);
  return out;
}

/** Every tap list in a node, with where it sits (its key, or `pill.tap`, `spentRows.tap`, `parts[1].tap`). */
function tapsOf(node: Node): { where: string; list: unknown[] }[] {
  const taps: { where: string; list: unknown[] }[] = [];
  for (const key of TAP_KEYS) if (Array.isArray(node[key])) taps.push({ where: key, list: node[key] as unknown[] });
  for (const key of NESTED_TAP_KEYS) {
    const holder = node[key];
    if (isObject(holder) && Array.isArray(holder.tap)) taps.push({ where: `${key}.tap`, list: holder.tap });
  }
  for (const key of LIST_TAP_KEYS) {
    const items = node[key];
    if (Array.isArray(items)) items.forEach((item, i) => isObject(item) && Array.isArray(item.tap) && taps.push({ where: `${key}[${i}].tap`, list: item.tap }));
  }
  return taps;
}

/**
 * Every condition in a node (`if`, `open`, `overIf`, `warnIf`, and each line's, key row's, tile's and part's `if` and
 * `overIf`).
 */
function condsOf(node: Node): { where: string; cond: unknown }[] {
  const conds: { where: string; cond: unknown }[] = [];
  for (const key of ["if", "open", "overIf", "warnIf"]) if (node[key] !== undefined) conds.push({ where: key, cond: node[key] });
  for (const list of ["lines", "rows", "tiles", "parts"]) {
    const items = node[list];
    if (!Array.isArray(items)) continue;
    items.forEach((item, i) => {
      if (!isObject(item)) return;
      for (const key of ["if", "overIf"]) if (item[key] !== undefined) conds.push({ where: `${list}[${i}].${key}`, cond: item[key] });
    });
  }
  return conds;
}

/** A condition's problems: its shape, and the shape of each condition inside `not` and `all`. */
function condProblems(cond: unknown, where: string, depth = 0): string[] {
  if (depth > MAX_DEPTH) return [`${where}: conditions nest too deep`];
  const r = validateAgainst(Cond as TSchema, cond);
  if (!r.ok) return r.errors.map((e) => `${where}${e}`);
  if (isObject(cond) && "not" in cond) return condProblems(cond.not, `${where}.not`, depth + 1);
  if (isObject(cond) && Array.isArray(cond.all)) return cond.all.flatMap((c, i) => condProblems(c, `${where}.all[${i}]`, depth + 1));
  return [];
}

/** The card's own shape. Empty when sound. */
export function checkTree(config: BlocksConfig): string[] {
  const errors: string[] = [];
  const visits = nodesOf(config.tree);
  if (visits.length > MAX_NODES) errors.push(`tree: a card can have at most ${MAX_NODES} blocks (this has ${visits.length})`);
  const ids = new Set<string>();
  for (const { node, entry, where, depth } of visits) {
    if (!isObject(node) || typeof node.b !== "string") {
      errors.push(`${where}: must be a block`);
      continue;
    }
    if (depth >= MAX_DEPTH && (Array.isArray(node.kids) || node.fallback !== undefined)) errors.push(`${where}: a card can nest at most ${MAX_DEPTH} deep`);
    if (!entry) {
      errors.push(`${where}: unknown block ${node.b}`);
      continue;
    }
    const at = `${where} (${node.b})`;
    const shape = validateAgainst(entry.schema, node);
    if (!shape.ok) {
      errors.push(...shape.errors.map((e) => `${at}${e}`));
      continue;
    }
    if (ids.has(node.id)) errors.push(`${at}: id ${node.id} is used twice`);
    ids.add(node.id);
    for (const { where: tw, list } of tapsOf(node)) {
      list.forEach((a, i) => {
        const name = isObject(a) && typeof a.do === "string" ? a.do : "";
        const action = actionEntry(name);
        if (!action) return void errors.push(`${at}.${tw}[${i}]: unknown action ${name}`);
        const r = validateAgainst(action.schema, a);
        if (!r.ok) errors.push(...r.errors.map((e) => `${at}.${tw}[${i}]${e}`));
      });
    }
    for (const { where: cw, cond } of condsOf(node)) errors.push(...condProblems(cond, `${at}.${cw}`));
  }
  for (const { where, cond } of [{ where: "summary.overIf", cond: config.summary.overIf }]) if (cond !== undefined) errors.push(...condProblems(cond, where));

  const reads = Object.entries(config.reads ?? {});
  if (reads.length > MAX_READS) errors.push(`reads: a card can have at most ${MAX_READS} reads (this has ${reads.length})`);
  for (const [name, read] of reads) {
    if (!NAME.test(name)) errors.push(`reads.${name}: a read's name is letters, digits and _`);
    const r = validateAgainst(Read, read);
    if (!r.ok) errors.push(...r.errors.map((e) => `reads.${name}${e}`));
  }
  for (const [name, decl] of Object.entries(config.state ?? {})) {
    if (!NAME.test(name)) errors.push(`state.${name}: a state's name is letters, digits and _`);
    const r = validateAgainst(StateDecl, decl);
    if (!r.ok) errors.push(...r.errors.map((e) => `state.${name}${e}`));
  }
  if (Array.isArray(config.pages?.onSwipe)) {
    config.pages.onSwipe.forEach((a, i) => {
      const action = actionEntry(a.do);
      if (!action) return void errors.push(`pages.onSwipe[${i}]: unknown action ${a.do}`);
      const r = validateAgainst(action.schema, a);
      if (!r.ok) errors.push(...r.errors.map((e) => `pages.onSwipe[${i}]${e}`));
    });
  }
  return errors;
}

// ---- what a card points at ---------------------------------------------------------------------------------------------

export type CheckField = { key: string; type: string };
export type CheckTable = { fields: readonly CheckField[]; write?: "open" | "locked" };
export type CheckEngine = { kind: string; tables: Record<string, string> };
export type BlocksContext = {
  tables: ReadonlyMap<string, CheckTable>;
  engine?: CheckEngine | null;
  /** The catalogue version the card must draw on; default the newest. */
  catalogue?: number;
};

const NUMERIC = ["number", "currency"];
const DATED = ["date", "datetime"];
/** What a page of a pager without an engine group carries; a week's or a month's also says itself in words (pageOf). */
const PAGE_INFO: Record<string, ValueKind> = { key: "text", from: "date", to: "date", name: "text" };
const CALENDAR_PAGE_INFO: Record<string, ValueKind> = { ...PAGE_INFO, title: "text", range: "text" };

type Use = { ref: string; where: string; iterating: boolean };

/** Every reference and every hole in a value, a condition, a tap or text, with where it was found. */
function usesIn(value: unknown, where: string, iterating: boolean, out: Use[]): void {
  if (typeof value === "string") {
    if (REF.test(value)) out.push({ ref: value, where, iterating });
    else for (const hole of holesOf(value)) out.push({ ref: `$${hole.path}`, where, iterating });
    return;
  }
  if (Array.isArray(value)) return value.forEach((v, i) => usesIn(v, `${where}[${i}]`, iterating, out));
  if (isObject(value)) for (const [k, v] of Object.entries(value)) if (k !== "kids" && k !== "fallback") usesIn(v, `${where}.${k}`, iterating, out);
}

/** Arithmetic steps in a node or summary: each `{ op, a, b }` value. */
function calcsIn(value: unknown, where: string, out: { where: string; calc: Record<string, unknown> }[]): void {
  if (Array.isArray(value)) return value.forEach((v, i) => calcsIn(v, `${where}[${i}]`, out));
  if (!isObject(value)) return;
  if (typeof value.op === "string" && "a" in value && "b" in value) out.push({ where, calc: value });
  for (const [k, v] of Object.entries(value)) if (k !== "kids" && k !== "fallback") calcsIn(v, `${where}.${k}`, out);
}

/** Every text an author wrote in a node: words with holes, never a reference or an enum. */
function textsIn(node: Record<string, unknown>, where: string, out: { where: string; text: string }[]): void {
  const TEXT_KEYS = new Set([
    ...["text", "caption", "pastCaption", "futureCaption", "overCaption", "label", "detail", "note", "center", "empty", "spentLabel", "tip"],
    ...["eyebrow", "sub", "head", "today", "later", "line", "actual", "forecast", "free", "allDone", "left", "more"],
    ...["word", "lead", "and", "item", "items", "none", "clear", "hint", "tomorrow", "one", "many", "caughtUp", "stop", "total"],
    ...["commitTotal", "other", "moneyTotal", "salaryTotal", "nothing", "add", "past", "words"],
    ...["title", "spent", "last", "plan", "commit", "gone", "before"],
  ]);
  for (const [k, v] of Object.entries(node)) {
    if (k === "kids" || k === "fallback") continue;
    if (typeof v === "string" && TEXT_KEYS.has(k) && !REF.test(v)) out.push({ where: `${where}.${k}`, text: v });
    else if (Array.isArray(v))
      v.forEach((x, i) => {
        // A list of words under a text key (a Heatmap key's `words`) is words too.
        if (typeof x === "string" && TEXT_KEYS.has(k) && !REF.test(x)) out.push({ where: `${where}.${k}[${i}]`, text: x });
        else if (isObject(x)) textsIn(x, `${where}.${k}[${i}]`, out);
      });
    else if (isObject(v)) textsIn(v, `${where}.${k}`, out);
  }
}

/** The text without its holes. */
const outsideHoles = (text: string) => text.replace(/\{[^}]*\}/g, "");

/** Where the card's state is used, by what type each use needs. */
function stateNeeds(config: BlocksConfig): { state: string; type: string; where: string }[] {
  const needs: { state: string; type: string; where: string }[] = [];
  if (config.pages) needs.push({ state: config.pages.state, type: "period", where: "pages.state" });
  for (const { node, where } of nodesOf(config.tree)) {
    if (!isObject(node)) continue;
    if (typeof node.pick === "string") needs.push({ state: node.pick, type: "date", where: `${where}.pick` });
    if (typeof node.show === "string") needs.push({ state: node.show, type: "bool", where: `${where}.show` });
    if (typeof node.set === "string") needs.push({ state: node.set, type: "text", where: `${where}.set` });
    if (isObject(node.home)) {
      const home = node.home as { pick?: unknown; set?: unknown };
      if (typeof home.pick === "string") needs.push({ state: home.pick, type: "date", where: `${where}.home.pick` });
      if (typeof home.set === "string") needs.push({ state: home.set, type: "text", where: `${where}.home.set` });
    }
    if (typeof node.view === "string") needs.push({ state: node.view, type: "text", where: `${where}.view` });
    if (isObject(node.views) && typeof node.views.state === "string") needs.push({ state: node.views.state, type: "text", where: `${where}.views.state` });
    if (isObject(node.group) && typeof node.group.state === "string") needs.push({ state: node.group.state, type: "bool", where: `${where}.group.state` });
    if (node.b === "sheet" && typeof node.state === "string") needs.push({ state: node.state, type: "bool", where: `${where}.state` });
    if (typeof node.hiddenUnless === "string") needs.push({ state: node.hiddenUnless, type: "bool", where: `${where}.hiddenUnless` });
    if (Array.isArray(node.rows)) node.rows.forEach((r, i) => isObject(r) && typeof r.hiddenUnless === "string" && needs.push({ state: r.hiddenUnless, type: "bool", where: `${where}.rows[${i}].hiddenUnless` }));
    for (const { where: tw, list } of tapsOf(node)) {
      list.forEach((a, i) => {
        if (isObject(a) && a.do === "toggle" && typeof a.state === "string") needs.push({ state: a.state, type: "bool", where: `${where}.${tw}[${i}]` });
        if (isObject(a) && a.do === "set" && typeof a.state === "string") needs.push({ state: a.state, type: "", where: `${where}.${tw}[${i}]` });
      });
    }
  }
  for (const [i, a] of (config.pages?.onSwipe ?? []).entries()) {
    const x = a as { do: string; state?: unknown };
    if ((x.do === "set" || x.do === "toggle") && typeof x.state === "string") needs.push({ state: x.state, type: x.do === "toggle" ? "bool" : "", where: `pages.onSwipe[${i}]` });
  }
  return needs;
}

type CardAction = { where: string; action: Record<string, unknown>; node?: Node; onEntry: boolean };

/** Every action of the card, with where it is, its block, and whether its `$item` is an entry (the block's entryTaps). */
function actionsOf(config: BlocksConfig): CardAction[] {
  const out: CardAction[] = [];
  for (const { node, entry, where } of nodesOf(config.tree)) {
    if (!isObject(node)) continue;
    for (const { where: tw, list } of tapsOf(node)) {
      const onEntry = Boolean(entry?.entryTaps?.includes(tw));
      list.forEach((a, i) => isObject(a) && out.push({ where: `${where}.${tw}[${i}]`, action: a, node, onEntry }));
    }
  }
  (config.pages?.onSwipe ?? []).forEach((a, i) => out.push({ where: `pages.onSwipe[${i}]`, action: a as Record<string, unknown>, onEntry: false }));
  return out;
}

/** Each list of each set a node names (To-do's Overdue and Upcoming), with where it is. */
function setListsOf(node: Node, where: string): { at: string; list: SetListConfig }[] {
  if (!Array.isArray(node.sets)) return [];
  return (node.sets as unknown[]).flatMap((set, i) =>
    isObject(set) && Array.isArray(set.lists) ? (set.lists as unknown[]).flatMap((list, j) => (isObject(list) ? [{ at: `${where}.sets[${i}].lists[${j}]`, list: list as SetListConfig }] : [])) : [],
  );
}

/** The reads whose entries a block draws: a day's spent rows, each list's days, each set's rows, a task list's rows. */
function entryReadsOf(node: Node): string[] {
  const refs: unknown[] = [];
  if (isObject(node.spentRows)) refs.push(node.spentRows.rows);
  if (Array.isArray(node.lists)) for (const list of node.lists) if (isObject(list)) refs.push(list.days);
  for (const { list } of setListsOf(node, "")) refs.push(list.rows);
  if (node.b === "taskRows") refs.push(node.rows);
  return refs.filter((r): r is string => typeof r === "string");
}

/** What a card points at, and the money rule. Run checkTree first: this assumes the shape is sound. */
export function checkBlocks(config: BlocksConfig, ctx: BlocksContext): string[] {
  const errors: string[] = [];
  const { tables, engine } = ctx;
  const catalogue = ctx.catalogue ?? Infinity;
  const own = tables.get(config.collection);
  if (!own) errors.push(`collection: unknown table ${config.collection}`);
  const engineTables = new Set(Object.values(engine?.tables ?? {}));

  // Engine groups.
  const groups: Partial<Record<"now" | "page", (typeof ENGINE_GROUPS)[string]>> = {};
  for (const [name, group] of Object.entries(config.values ?? {}) as ["now" | "page", string | undefined][]) {
    if (!group) continue;
    const g = ENGINE_GROUPS[group];
    if (!g) {
      errors.push(`values.${name}: unknown engine value ${group}`);
      continue;
    }
    if (g.engine !== engine?.kind) errors.push(`values.${name}: ${group} needs the ${g.engine} engine`);
    if (g.since > catalogue) errors.push(`values.${name}: ${group} needs catalogue ${g.since}`);
    if (name === "now" && g.perPage) errors.push(`values.now: ${group} is worked out per page; name it page`);
    if (name === "page" && !g.perPage) errors.push(`values.page: ${group} is worked out once; name it now`);
    if (name === "page" && config.pages?.by !== "payMonth") errors.push(`values.page: ${group} needs pages by payMonth`);
    groups[name] = g;
  }
  const money = Object.keys(groups).length > 0;
  if (config.pages && config.pages.by !== "payMonth" && (config.pages.from === "first" || config.pages.to === "first")) errors.push(`pages: "first" is a pay month's; page by ${config.pages.by} from an offset`);

  // Reads.
  const reads = new Map(Object.entries((config.reads ?? {}) as Record<string, ReadConfig>));
  for (const [name, read] of reads) errors.push(...readProblems(name, read, config, ctx, money));

  // State.
  const state = (config.state ?? {}) as Record<string, { type: string }>;
  for (const need of stateNeeds(config)) {
    const decl = state[need.state];
    if (!decl) errors.push(`${need.where}: unknown state ${need.state}`);
    else if (need.type && decl.type !== need.type) errors.push(`${need.where}: ${need.state} must be a ${need.type} state (it is ${decl.type})`);
  }

  // Blocks and actions on this catalogue.
  for (const { node, entry, where } of nodesOf(config.tree)) if (entry && entry.since > catalogue) errors.push(`${where}: ${node.b} needs catalogue ${entry.since}`);
  /** The tables whose rows an action writes: those its block draws entries from, else the card's own. */
  const tablesWritten = (node: Node | undefined): string[] => {
    const keys = (node ? entryReadsOf(node) : []).flatMap((ref) => {
      const read = reads.get(parseRef(ref)?.path[0] ?? "");
      return read ? [read.table ?? config.collection] : [];
    });
    return keys.length ? [...new Set(keys)] : [config.collection];
  };
  for (const { where, action, node, onEntry } of actionsOf(config)) {
    const a = actionEntry(String(action.do));
    if (a && a.since > catalogue) errors.push(`${where}: ${a.name} needs catalogue ${a.since}`);
    if (action.do === "navigate" && typeof action.table === "string" && !tables.has(action.table)) errors.push(`${where}: unknown table ${action.table}`);
    // Only a block's entry taps draw entries; elsewhere $item is a day or a group.
    if (action.do === "openRow" && (action.row !== "$item.id" || !onEntry)) errors.push(`${where}: openRow opens an entry a list draws, $item.id`);
    if (action.do === "toggleDone") {
      if (!config.doneField) errors.push(`${where}: toggleDone needs the card's doneField`);
      for (const key of tablesWritten(node)) {
        const table = tables.get(key);
        if (table?.write === "locked" || engineTables.has(key)) errors.push(`${where}: toggleDone can't write ${key}, which only its engine writes`);
        if (config.doneField && table && !table.fields.some((f) => f.key === config.doneField && f.type === "boolean")) errors.push(`doneField: ${config.doneField} must be a boolean field of ${key}`);
      }
    }
  }
  if (config.doneAtField && own && !own.fields.some((f) => f.key === config.doneAtField && DATED.includes(f.type))) errors.push(`doneAtField: ${config.doneAtField} must be a date field of ${config.collection}`);

  // An eye flips a state, and a day's spent rows show fields of the table their read reads.
  for (const { node, where } of nodesOf(config.tree)) {
    if (!isObject(node)) continue;
    if (Array.isArray(node.rows)) node.rows.forEach((r, i) => isObject(r) && r.eye && !r.hiddenUnless && errors.push(`${where}.rows[${i}]: the eye needs hiddenUnless, the state it flips`));
    const spent = node.spentRows as SpentRowsConfig | undefined;
    const read = spent ? reads.get(parseRef(spent.rows)?.path[0] ?? "") : undefined;
    const key = read ? (read.table ?? config.collection) : "";
    const table = tables.get(key);
    if (!spent || !table) continue;
    for (const attr of ["titleField", "subField", "valueField"] as const) {
      const field = spent[attr];
      if (field && !table.fields.some((f) => f.key === field)) errors.push(`${where}.spentRows.${attr}: ${key} has no field ${field}`);
    }
  }

  // References.
  const uses: Use[] = [];
  usesIn(config.summary, "summary", false, uses);
  for (const { node, where, iterating } of nodesOf(config.tree)) if (isObject(node)) usesIn(node, where, iterating || Boolean(blockEntry(node.b)?.iterates), uses);
  usesIn(config.pages?.onSwipe, "pages.onSwipe", false, uses);
  const scopes: Scopes = { groups, reads, state, pages: config.pages?.by ?? null };
  for (const use of uses) {
    const problem = refProblem(use, scopes);
    if (problem) errors.push(`${use.where}: ${problem}`);
    else if (use.where.startsWith("summary")) {
      const scope = parseRef(use.ref)?.scope;
      if (scope !== "now" && scope !== "read") errors.push(`${use.where}: a summary reads $now or $read, not ${use.ref}`);
    }
  }
  // Each block's references are the kind it draws: a list of days, a series, rows.
  for (const { node, where } of nodesOf(config.tree)) {
    if (!isObject(node)) continue;
    for (const [attr, allowed] of Object.entries(REF_KINDS[node.b] ?? {})) {
      const ref = attr.split(".").reduce<unknown>((at, k) => (isObject(at) ? at[k] : undefined), node);
      if (typeof ref !== "string" || !REF.test(ref)) continue;
      const kind = refKind(ref, scopes);
      if (kind && !allowed.includes(kind)) errors.push(`${where}.${attr}: ${ref} is ${KIND_WORDS[kind] ?? kind}, not ${allowed.map((k) => KIND_WORDS[k] ?? k).join(" or ")}`);
    }
    // A set's lists are rows reads, and its rows show fields of each read's table.
    for (const { at, list } of setListsOf(node, where)) {
      const kind = refKind(list.rows, scopes);
      if (kind && kind !== "rows") {
        errors.push(`${at}.rows: ${list.rows} is ${KIND_WORDS[kind] ?? kind}, not ${KIND_WORDS.rows}`);
        continue;
      }
      const read = reads.get(parseRef(list.rows)?.path[0] ?? "");
      const key = read?.table ?? config.collection;
      const table = read && tables.get(key);
      if (!table) continue;
      const shown: [string, unknown][] = [[`${where}.titleField`, node.titleField], [`${where}.timeField`, node.timeField], [`${at}.subField`, list.subField], [`${where}.badge.field`, badgeField(node)]];
      for (const [attr, field] of shown) if (typeof field === "string" && !table.fields.some((f) => f.key === field)) errors.push(`${attr}: ${key} has no field ${field}`);
    }
    // What's ahead, beside the sets, is counted by value reads.
    if (Array.isArray(node.ahead))
      (node.ahead as unknown[]).forEach((ref, i) => {
        const kind = typeof ref === "string" ? refKind(ref, scopes) : null;
        if (kind && kind !== "value") errors.push(`${where}.ahead[${i}]: ${String(ref)} is ${KIND_WORDS[kind] ?? kind}, not ${KIND_WORDS.value}`);
      });
    // A list's days are a days read, and its rows show fields of that read's table.
    if (!Array.isArray(node.lists)) continue;
    (node.lists as ListConfig[]).forEach((list, i) => {
      const at = `${where}.lists[${i}]`;
      const kind = refKind(list.days, scopes);
      if (kind && kind !== "days") return void errors.push(`${at}.days: ${list.days} is ${KIND_WORDS[kind] ?? kind}, not ${KIND_WORDS.days}`);
      const read = reads.get(parseRef(list.days)?.path[0] ?? "");
      const key = read?.table ?? config.collection;
      const table = read && tables.get(key);
      if (!table) return;
      const shown: [string, unknown][] = [[`${where}.titleField`, node.titleField], [`${where}.timeField`, node.timeField], [`${at}.subField`, list.subField], [`${where}.badge.field`, badgeField(node)]];
      for (const [attr, field] of shown) if (typeof field === "string" && !table.fields.some((f) => f.key === field)) errors.push(`${attr}: ${key} has no field ${field}`);
    });
  }

  // The money rule.
  const calcs: { where: string; calc: Record<string, unknown> }[] = [];
  calcsIn(config.summary, "summary", calcs);
  for (const { node, where } of nodesOf(config.tree)) if (isObject(node)) calcsIn(node, where, calcs);
  for (const { where, calc } of calcs) {
    for (const side of ["a", "b"]) {
      const v = calc[side];
      const scope = typeof v === "string" ? parseRef(v)?.scope : undefined;
      if (scope === "now" || scope === "page" || scope === "item") errors.push(`${where}.${side}: arithmetic over ${v} is refused; a card can only show an engine's figures`);
    }
  }
  if (money) {
    const texts: { where: string; text: string }[] = [];
    textsIn(config.summary as Record<string, unknown>, "summary", texts);
    for (const { node, where } of nodesOf(config.tree)) if (isObject(node)) textsIn(node, where, texts);
    for (const { where, text } of texts) if (/\d/.test(outsideHoles(text))) errors.push(`${where}: a money card's words can't hold a figure of their own ("${text}")`);
  }
  return errors;
}

type ReadConfig = {
  table?: string;
  kind: (typeof READ_KINDS)[number];
  aggregate?: string;
  field?: string;
  groupBy?: { field: string; bucket: string };
  period?: { by: string; preset?: string; offset?: number | "page"; field?: string; toDate?: boolean; upTo?: boolean; onward?: boolean; fromToday?: number };
  filters?: { field: string }[];
  sort?: { field: string; then?: string };
};

/** The field a day's rows badge (`badge.field`, To-do's priority), if they have one. */
const badgeField = (node: Record<string, unknown>): unknown => (isObject(node.badge) ? node.badge.field : undefined);
type SpentRowsConfig = { rows: string; titleField: string; subField?: string; valueField?: string };
type ListConfig = { label: string; days: string; tone: string; subField?: string };
type SetListConfig = { label: string; rows: string; tone: string; subField?: string };

function readProblems(name: string, read: ReadConfig, config: BlocksConfig, ctx: BlocksContext, money: boolean): string[] {
  const errors: string[] = [];
  const at = `reads.${name}`;
  const key = read.table ?? config.collection;
  const table = ctx.tables.get(key);
  if (!table) return [`${at}: unknown table ${key}`];
  const field = (k: string | undefined, label: string, types?: string[], what?: string) => {
    if (!k) return;
    const f = table.fields.find((x) => x.key === k);
    if (!f) errors.push(`${at}.${label}: ${key} has no field ${k}`);
    else if (types && !types.includes(f.type)) errors.push(`${at}.${label}: ${k} must be ${what}`);
  };
  if (read.kind === "value" || read.kind === "series") {
    if (!read.aggregate) errors.push(`${at}: ${read.kind} reads need an aggregate`);
    else if (read.aggregate !== "count") {
      if (!read.field) errors.push(`${at}: field is required unless aggregate is count`);
      field(read.field, "field", NUMERIC, "a number or currency field");
    } else field(read.field, "field");
  }
  if (read.kind === "series") {
    if (!read.groupBy) errors.push(`${at}: series reads need groupBy`);
    else field(read.groupBy.field, "groupBy.field", read.groupBy.bucket === "value" ? undefined : DATED, "a date field");
  } else if (read.groupBy) errors.push(`${at}: groupBy is only for series reads`);
  if (read.sort && read.kind !== "rows" && read.kind !== "days") errors.push(`${at}: sort is only for rows and days reads`);
  field(read.sort?.field, "sort.field");
  field(read.sort?.then, "sort.then");
  (read.filters ?? []).forEach((f, i) => field(f.field, `filters[${i}].field`));
  const p = read.period;
  if (p) {
    if (p.by === "calendar" && !p.preset) errors.push(`${at}.period: a calendar period needs a preset`);
    if (p.by === "payMonth" && p.preset) errors.push(`${at}.period: a pay month has no preset`);
    if (p.by === "payMonth" && ctx.engine?.kind !== "pay_month_money") errors.push(`${at}.period: pay months need the pay_month_money engine`);
    if (p.offset === "page" && !config.pages) errors.push(`${at}.period: offset page needs the card's pages`);
    if (p.upTo && p.toDate) errors.push(`${at}.period: upTo and toDate don't go together`);
    if (p.onward && (p.upTo || p.toDate)) errors.push(`${at}.period: onward goes with neither upTo nor toDate`);
    if (p.fromToday !== undefined && (p.by !== "calendar" || p.offset === "page" || p.upTo)) errors.push(`${at}.period: fromToday counts from today, in a calendar period read for itself, not by page or up to`);
    const dateKey = p.field;
    if (dateKey) field(dateKey, "period.field", DATED, "a date field");
    else if (!table.fields.some((f) => DATED.includes(f.type))) errors.push(`${at}.period: ${key} has no date field to read the period by`);
  }
  // A days read sends every entry of every day, so its days are bounded: a page, a week or a month, never a year.
  if (read.kind === "days" && (!p || p.upTo || p.onward || p.preset === "year")) errors.push(`${at}: a days read covers a pay month, a month, a week or a day, at most ${MAX_READ_DAYS} days`);
  if (money && p?.by !== "payMonth") errors.push(`${at}: a money card reads by pay month only`);
  return errors;
}

type Scopes = {
  groups: Partial<Record<"now" | "page", { values: Record<string, ValueKind> }>>;
  reads: ReadonlyMap<string, ReadConfig>;
  state: Record<string, unknown>;
  /** What the card's pager pages by, or null for a card with none. */
  pages: PageBy | null;
};

/** What `$page` holds on the card: its engine group's values, else what pageOf gives its unit. */
const pageValues = (s: Scopes): Record<string, ValueKind> =>
  s.groups.page?.values ?? (s.pages === "week" || s.pages === "month" ? CALENDAR_PAGE_INFO : PAGE_INFO);

/** What a reference names, by the block attributes that take one. `series`, `rows` and `days` are reads of that kind. */
type RefKind = ValueKind | "series" | "rows" | "days" | "value" | "state" | "item";

/** The kinds each block's reference attributes take, by the attribute's path in the node. */
const REF_KINDS: Record<string, Record<string, readonly RefKind[]>> = {
  payCalendar: { days: ["list", "series"] },
  dayColumns: { days: ["list", "series"] },
  dayCards: { days: ["list", "series"], "spentRows.rows": ["days"] },
  limitBar: { days: ["list", "series"] },
  note: { lines: ["list"] },
  keyRows: { items: ["list", "series"] },
  ring: { series: ["series"] },
  breakdown: { days: ["list"], cats: ["series"] },
  taskRows: { rows: ["rows"] },
};

const KIND_WORDS: Partial<Record<RefKind, string>> = {
  money: "money",
  number: "a number",
  bool: "a yes or no",
  text: "words",
  date: "a date",
  list: "a list",
  series: "a series",
  rows: "rows",
  days: "entries by day",
  value: "a value",
  state: "a state",
  item: "an item",
};

/** The kind a reference that resolves names, or null when that isn't known. */
function refKind(raw: string, s: Scopes): RefKind | null {
  const ref = parseRef(raw);
  if (!ref) return null;
  const [first, second] = ref.path;
  switch (ref.scope) {
    case "now":
      return (first && s.groups.now?.values[first]) || null;
    case "page":
      return (first && pageValues(s)[first]) || null;
    case "read": {
      const read = first ? s.reads.get(first) : undefined;
      if (!read) return null;
      return second ? "number" : read.kind;
    }
    case "state":
      return "state";
    case "item":
      return first ? (DAY_VALUES[first] ?? null) : "item";
  }
}

function refProblem(use: Use, s: Scopes): string | null {
  const ref = parseRef(use.ref);
  if (!ref) return `${use.ref} is not a reference`;
  const [first, second, ...rest] = ref.path;
  switch (ref.scope) {
    case "now": {
      const g = s.groups.now;
      if (!g) return `${use.ref} needs values.now`;
      if (!first || !(first in g.values)) return `${use.ref}: the engine has no value ${first ?? ""}`;
      return second ? `${use.ref}: ${first} has no ${second}` : null;
    }
    case "page": {
      if (!s.pages) return `${use.ref} needs the card's pages`;
      const values = pageValues(s);
      if (!first || !(first in values)) return `${use.ref}: a page has no ${first ?? ""}`;
      return second ? `${use.ref}: ${first} has no ${second}` : null;
    }
    case "read": {
      const read = first ? s.reads.get(first) : undefined;
      if (!read) return `${use.ref}: unknown read ${first ?? ""}`;
      if (!second) return null;
      if (read.kind !== "series" || !["count", "sum"].includes(second) || rest.length) return `${use.ref}: only a series read has .count and .sum`;
      return null;
    }
    case "state":
      if (!first || !(first in s.state)) return `${use.ref}: unknown state ${first ?? ""}`;
      return second ? `${use.ref}: a state has no ${second}` : null;
    case "item":
      if (!use.iterating) return `${use.ref} is only read under a block that draws a list`;
      if (first && second) return `${use.ref}: an item's ${first} has no ${second}`;
      return null;
  }
}

/** The day fields `$item` may read under a block drawing days, for the apps' binders. */
export const ITEM_DAY_VALUES = DAY_VALUES;

// ---- across a page -----------------------------------------------------------------------------------------------------

/** Keys unique, scroll targets resolve, a shared state one type. Components of other types are left alone. */
export function checkPage(components: readonly { type: string; title?: string; config: unknown }[]): string[] {
  const errors: string[] = [];
  const cards = components.filter((c) => c.type === "blocks" && isObject(c.config)).map((c) => ({ title: c.title ?? "", config: c.config as BlocksConfig }));
  const keys = new Set<string>();
  for (const { config } of cards) {
    if (keys.has(config.key)) errors.push(`card key ${config.key} is used twice`);
    keys.add(config.key);
  }
  const shared = new Map<string, string>();
  for (const { config } of cards) {
    for (const { where, action } of actionsOf(config)) {
      if (action.do === "scrollTo" && !keys.has(String(action.component))) errors.push(`${config.key}: ${where}: no card has the key ${String(action.component)}`);
    }
    for (const [name, decl] of Object.entries((config.state ?? {}) as Record<string, { type: string; shared?: boolean }>)) {
      if (!decl.shared) continue;
      const seen = shared.get(name);
      if (seen && seen !== decl.type) errors.push(`${config.key}: shared state ${name} is a ${decl.type} here and a ${seen} on another card`);
      else shared.set(name, decl.type);
    }
  }
  return errors;
}

// ---- schema edits ------------------------------------------------------------------------------------------------------

/** Every field of the card's own table it reads: its reads of that table and its done fields. */
export function blocksFieldKeys(config: BlocksConfig): string[] {
  const keys = new Set<string>();
  for (const read of Object.values((config.reads ?? {}) as Record<string, ReadConfig>)) {
    if ((read.table ?? config.collection) !== config.collection) continue;
    for (const k of [read.field, read.groupBy?.field, read.period?.field, read.sort?.field, read.sort?.then, ...(read.filters ?? []).map((f) => f.field)]) if (k) keys.add(k);
  }
  for (const k of [config.doneField, config.doneAtField]) if (k) keys.add(k);
  /** Whether a reference reads the card's own table. */
  const readsOwn = (ref: string) => {
    const read = (config.reads as Record<string, ReadConfig> | undefined)?.[parseRef(ref)?.path[0] ?? ""];
    return !!read && (read.table ?? config.collection) === config.collection;
  };
  for (const { node } of nodesOf(config.tree)) {
    if (!isObject(node)) continue;
    if (node.b === "taskRows") for (const k of [node.title, node.due]) if (typeof k === "string") keys.add(k);
    const spent = node.spentRows as SpentRowsConfig | undefined;
    if (isObject(spent) && readsOwn(spent.rows)) for (const k of [spent.titleField, spent.subField, spent.valueField]) if (k) keys.add(k);
    for (const list of Array.isArray(node.lists) ? (node.lists as ListConfig[]) : []) {
      if (readsOwn(list.days)) for (const k of [node.titleField, node.timeField, list.subField, badgeField(node)]) if (typeof k === "string") keys.add(k);
    }
    for (const { list } of setListsOf(node, "")) {
      if (readsOwn(list.rows)) for (const k of [node.titleField, node.timeField, list.subField, badgeField(node)]) if (typeof k === "string") keys.add(k);
    }
  }
  return [...keys];
}

// ---- what a template needs of a build --------------------------------------------------------------------------------

type SpecLike = {
  components: readonly { type: string; config: unknown }[];
  engine?: { kind: string } | null;
  setup?: { steps: readonly { kind: string }[] } | null;
  change?: { rows: readonly { opens?: string }[] } | null;
};

/**
 * The lowest catalogue a build must know to run a template: the highest `since` of every block, action, engine value,
 * sheet, step kind, `opens` and engine kind it names. 0 for a template that names none (an old build runs it).
 */
export function minCatalogueOf(spec: SpecLike): number {
  let min = 0;
  const need = (since: number | undefined) => {
    if (since !== undefined && since > min) min = since;
  };
  for (const comp of spec.components) {
    if (comp.type !== "blocks" || !isObject(comp.config)) continue;
    const config = comp.config as BlocksConfig;
    for (const { entry } of nodesOf(config.tree)) need(entry?.since);
    for (const { action } of actionsOf(config)) {
      need(actionEntry(String(action.do))?.since);
      if (action.do === "openSheet") need(SHEETS.find((x) => x.name === action.sheet)?.since);
    }
    for (const group of Object.values(config.values ?? {})) if (group) need(ENGINE_GROUPS[group]?.since);
  }
  if (spec.engine) need(ENGINE_KINDS.find((e) => e.name === spec.engine!.kind)?.since);
  for (const step of spec.setup?.steps ?? []) need(STEP_KIND_SINCE[step.kind]);
  for (const row of spec.change?.rows ?? []) if (row.opens) need(OPENS_SINCE[row.opens]);
  return min;
}
