/**
 * INGEST DATA · step 2 · DECIDE · the questions
 * Sent as ONE request to Jev (or, without a Jev route, rendered into the Qwen fallback prompt in
 * fallback.ts). No free text comes back: each question is answered with an option key, a probability
 * distribution over its options and a confidence.
 *
 * Nothing here is about a particular app or domain. What the model knows of the person's apps comes from context the
 * system derives itself: each table's card (cards.ts, from the schema: what kind of values an entry holds), the
 * newest rows of each table, and the person's own past entries that read like this one, with where they went (memory.ts).
 */
import type { listCollections } from "@/lib/apps";
import type { ChoiceQuestion } from "@/lib/ai/jev";
import type { App } from "@/lib/db/schema";
import { NONE_KEY } from "@/lib/ingest/plan";
import { summarizeRow, type HabitExample, type PastEntry, type RecentRows, type RelatedRecords } from "@/lib/ingest/memory";
import type { Candidate, ParsedValues } from "@/lib/ingest/types";
import { tableCard } from "./cards";

type CollectionCtx = Awaited<ReturnType<typeof listCollections>>[number];

/** Option key meaning "no table fits", offered on the routing question. */
export const NONE = NONE_KEY;
/** Option key meaning "the entry says nothing about this label", offered on every label question. */
export const UNKNOWN = "not_mentioned";

export type AppCtx = { key: string; app: App; tables: { key: string; col: CollectionCtx }[] };

/** Context derived from the person's own data (memory.ts), all optional: without it the questions read the schema only. */
export type DecideContext = {
  /** collectionId -> its newest rows. */
  recent?: RecentRows;
  /** Past entries that read like this one, most similar first. */
  similar?: PastEntry[];
  /** The person's records whose text shares this entry's words, per table, best first (memory.ts affinityShares). */
  related?: RelatedRecords[];
  /** Where the person's past entries said the same way (the same kinds of values, with words or not) went (memory.ts habitExamples). */
  habits?: HabitExample[];
};

/** Jev's Choice limit is 255 options: at most 254 tables plus "none of these" on the routing question. */
const MAX_OPTIONS = 255;

/** Spoken and typed entries are loose. Said once, on the routing question. */
const LOOSE =
  "Entries are dictated or typed loosely, in any language or a mix of languages, with filler words, and speech-to-text can mishear words and numbers. A wish, plan, request or to-do is still an entry for the table it is about, and so is a plain statement of a fact or a value without any verb like \"add\" or \"save\". When the entry names an app, a table or its subject, follow it, even if the name is misheard or approximate.";

/** "None of these": narrow, so it never absorbs a plain entry (see buildQuestions). */
const NONE_CRITERION = {
  what: "Only when the entry is not meant to be kept in any of these tables: a greeting, thanks or small talk, a question or command to the assistant, a microphone test, or a subject none of the tables records.",
  not: "Never just because the entry is short, informal, has no verb, is partly misheard, or states a fact or a value instead of asking to save it.",
};

/** Option keys of the intent question: a new entry, or a change to one already saved (the mic only adds). */
export const ADDS = "add";
export const CHANGES = "change";

/**
 * Whether the entry adds something or means to change what is already saved. The mic only adds (the founder's decision
 * of 10 Nov 2026): the pipeline writes nothing for a change (held-reason.ts EDIT_REFUSED). Narrow on purpose, as "none
 * of these" is: a new entry that says it is done, or that something in the world changed, is still an entry.
 */
const INTENT_CRITERIA: ChoiceQuestion["criteria"] = {
  [ADDS]: {
    what: "Adds something new to keep: something bought or paid, money received, a to-do, a plan, a note, a value or a fact, in any form.",
    not: "Not a request to alter, tick off or remove an entry that was saved before.",
    examples: ["lunch twelve ringgit", "dentist Thursday 3pm", "called the bank, done", "petrol went up to 2.05 today"],
  },
  [CHANGES]: {
    what: "Asks to change something already saved: a new value for an existing entry, a correction, marking an existing entry done or not done, moving it, or deleting or undoing it.",
    not: "Never for a new entry, even one that says it is already done or that something changed in the world.",
    examples: ["change the rent to 1,500", "delete yesterday's coffee", "mark the dentist done", "the lunch was 15 not 12", "remove the last one"],
  },
};

/** A table as a routing option: its card, then what its newest entries look like (their real wording and values). */
function tableOption(x: { col: CollectionCtx }, recent?: RecentRows): string {
  const rows = (recent?.get(x.col.id) ?? []).map((r) => summarizeRow(x.col.fields, r)).filter(Boolean);
  return `${tableCard(x.col)}${rows.length ? ` Latest entries: ${rows.map((r) => `{${r}}`).join("; ")}.` : ""}`;
}

/**
 * The questions, all answered in ONE request (Jev evaluates them in parallel):
 *   route            which table, over every table of every app plus "none of these", in ONE distribution
 *   intent           add (a new entry) or change (something already saved: the mic only adds, so nothing is written)
 *   label:<t>:<f>    the value of every choice field of every table, or "not mentioned"
 *   pick:<role>      which parsed amount / date is THE one, only with `picks` and when the parsers found several
 *                    (see `parsed`). For a caller that builds the row from the parsed values (record.ts buildRecord
 *                    reads a `pick:` answer); the web capture pipeline never does (EXTRACT reads every value), so it
 *                    does not ask them.
 * Only the answers on the chosen path are used; all are stored.
 *
 * One joint routing question, not "which app" then "which table": asked separately, the app level's "none of these"
 * vetoed entries the table level would have taken (2026-10: an entry scored "none" 0.77 among apps while its table
 * scored well inside the app). One distribution over (app, table) pairs plus none lets the pipeline weigh it with
 * fill-ability and memory (plan.ts fuseRoute).
 *
 * "None of these" is defined narrowly on purpose: offered as "not a data entry at all", it absorbed every to-do phrased
 * as a wish and every plain statement of a value, which is how people dictate.
 */
export function buildQuestions(apps: AppCtx[], parsed?: ParsedValues, ctx: DecideContext = {}, opts: { picks?: boolean } = {}): Record<string, ChoiceQuestion> {
  const q: Record<string, ChoiceQuestion> = {};
  const tables = apps.flatMap((a) => a.tables).slice(0, MAX_OPTIONS - 1);
  const criteria: ChoiceQuestion["criteria"] = {};
  for (const x of tables) criteria[x.key] = tableOption(x, ctx.recent);
  criteria[NONE] = NONE_CRITERION;
  q.route = {
    type: "choice",
    instructions:
      tables.length > 1
        ? `Which of the person's tables should this spoken or typed entry be saved into? Each option says what an entry of that table holds. Choose the table whose entries the person is adding: values that match what a table holds (the kinds of numbers, units, dates and words it takes) point to that table, and a new item goes to the table that records such items, not to a table of details about existing ones. When the person's past entries like this one are listed, they show where such entries belong. ${LOOSE}`
        : `Is this spoken or typed entry something to keep in the "${tables[0]?.col.label ?? ""}" table? The option says what an entry of it holds. When the person's past entries like this one are listed, they show where such entries belong. ${LOOSE}`,
    criteria,
  };
  q.intent = {
    type: "choice",
    instructions: `Does this spoken or typed entry add something new to keep, or ask to change something the person already saved? ${LOOSE}`,
    criteria: INTENT_CRITERIA,
  };
  for (const x of tables) {
    for (const f of x.col.fields) {
      if (f.type !== "select" || !f.options.choices?.length) continue;
      const opts: ChoiceQuestion["criteria"] = {};
      for (const ch of f.options.choices.slice(0, MAX_OPTIONS - 1)) opts[ch.value] = ch.description ? `${ch.label}: ${ch.description}` : ch.label;
      opts[UNKNOWN] = "The entry gives no information about this.";
      q[`label:${x.key}:${f.key}`] = {
        type: "choice",
        instructions: `If this entry is a "${x.col.label}" entry, what is its ${f.label}?${f.description ? ` (${f.description})` : ""}${pastLabels(ctx.similar, x.col.id, f.key, f.options.choices)}`,
        criteria: opts,
      };
    }
  }
  // Several amounts or dates in one entry: which one is THE amount / date, asked in the same request for a caller that
  // fills the field from the parsed candidates (src/lib/ingest/parse.ts) through buildRecord. Off unless asked for: the
  // web pipeline's EXTRACT reads every value, so no answer of these would be read.
  for (const role of opts.picks ? (["amount", "date"] as const) : []) {
    const list = (parsed?.candidates ?? []).filter((c) => c.role === role).slice(0, MAX_OPTIONS);
    if (list.length < 2) continue;
    q[`pick:${role}`] = {
      type: "choice",
      instructions:
        role === "amount"
          ? "Several amounts were said. Which one is the amount this entry records, rather than a quantity or the total of something else? When they belong to different items and none is singled out, no option is better than another."
          : "Several dates were said. Which one is when the entry happened (or is due)?",
      criteria: Object.fromEntries(list.map((c) => [c.key, describeCandidate(c)])),
    };
  }
  return q;
}

/** " The person's similar past entries here had: Food, Food." — only values they actually stored, most similar first. */
function pastLabels(similar: PastEntry[] | undefined, collectionId: string, fieldKey: string, choices: { value: string; label: string }[]): string {
  const seen: string[] = [];
  for (const e of similar ?? []) {
    if (e.collectionId !== collectionId) continue;
    for (const row of e.values) {
      const v = row[fieldKey];
      const label = choices.find((c) => c.value === v)?.label;
      if (label) seen.push(`${label} ("${e.transcript.slice(0, 60)}")`);
    }
  }
  return seen.length ? ` The person's similar past entries in this table had: ${seen.slice(0, 3).join(", ")}.` : "";
}

/**
 * The person's past entries most like this one, as lines for the state (what they said, where it went, what was stored),
 * then the tables whose records hold the same words (what they already keep there), then where entries said the same
 * way went (their habits: a person who says "<item> <price>" all day). Null when there is none of these.
 */
export function pastEntriesBlock(apps: AppCtx[], similar: PastEntry[] = [], related: RelatedRecords[] = [], habits: HabitExample[] = []): string | null {
  const tableOf = new Map(apps.flatMap((a) => a.tables.map((x) => [x.col.id, x.col] as const)));
  const lines = similar.flatMap((e) => {
    const col = tableOf.get(e.collectionId);
    if (!col) return [];
    const row = e.values[0] ? summarizeRow(col.fields, e.values[0]) : "";
    return [`- "${e.transcript.slice(0, 120)}" went to ${col.label} (${col.app.name} app)${row ? `: ${row}` : ""}${e.strong ? " (confirmed by the person)" : ""}`];
  });
  const kept = related.slice(0, 3).flatMap((r) => {
    const col = tableOf.get(r.collectionId);
    return col && r.values.length ? [`- ${col.label} (${col.app.name} app) has ${r.values.map((v) => JSON.stringify(v.slice(0, 40))).join(", ")}`] : [];
  });
  const usual = habits.flatMap((h) => {
    const col = tableOf.get(h.collectionId);
    return col ? [`- ${col.label} (${col.app.name} app): ${h.count} time${h.count === 1 ? "" : "s"}${h.examples.length ? `, such as ${h.examples.map((x) => JSON.stringify(x)).join(", ")}` : ""}`] : [];
  });
  const blocks = [
    lines.length ? `The person's past entries that read most like this one:\n${lines.join("\n")}` : null,
    kept.length ? `The person's own records with the same words:\n${kept.join("\n")}` : null,
    usual.length ? `Where the person's past entries said the same way (the same kinds of values) went:\n${usual.join("\n")}` : null,
  ].filter(Boolean);
  return blocks.length ? blocks.join("\n\n") : null;
}

/**
 * The state Jev answers about: the person's past entries most like this one, then the new entry, last and clearly
 * marked. Just the transcript when there is no memory, as before.
 */
export function decideState(transcript: string, past: string | null): string {
  return past ? `${past}\n\nNew entry to file: """${transcript}"""` : transcript;
}

function describeCandidate(c: Candidate): string {
  return `${c.role} ${c.value}${c.unit ? ` (${c.unit})` : ""}, said as "${c.text}"`;
}
