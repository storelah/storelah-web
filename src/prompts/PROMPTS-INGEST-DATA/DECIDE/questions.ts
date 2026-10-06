/**
 * INGEST DATA · step 2 · DECIDE · the questions
 * Sent as ONE request to Jev (or, without a Jev route, rendered into the Qwen fallback prompt in
 * fallback.ts). No free text comes back: each question is answered with an option key, a probability
 * distribution over its options and a confidence.
 */
import type { listCollections } from "@/lib/apps";
import type { ChoiceQuestion } from "@/lib/ai/jev";
import type { App } from "@/lib/db/schema";
import { intentQuestion } from "@/lib/ingest/intent";
import type { Candidate, ParsedValues } from "@/lib/ingest/types";

type CollectionCtx = Awaited<ReturnType<typeof listCollections>>[number];

/** Option key meaning "no app / no table fits", offered on every routing question. */
export const NONE = "none_of_these";
/** Option key meaning "the entry says nothing about this label", offered on every label question. */
export const UNKNOWN = "not_mentioned";

export type AppCtx = { key: string; app: App; tables: { key: string; col: CollectionCtx }[] };

/**
 * The questions, all answered in ONE request (Jev evaluates them in parallel):
 *   app              which app, from each app's name, description and tables (only when several apps are in play)
 *   table:<app>      which table within that app, or none (always; with one table it is a yes/no gate)
 *   label:<t>:<f>    the value of every choice field of every table, or "not mentioned"
 * Only the answers on the chosen path are used; all are stored.
 */
/**
 * What a table records, for a decision model: its name and description, and the fields an entry fills. Fields matter
 * most: an app's own description often says what its view shows ("Shows overdue tasks…"), while the fields say what
 * a spoken entry for it contains ("title, due date, urgency").
 */
const records = (x: { col: CollectionCtx }) => `${x.col.label}: ${x.col.description} Each entry has: ${x.col.fields.map((f) => f.label).join(", ")}.`;

/** Spoken and typed entries are loose. Said once, for every routing question. */
const LOOSE =
  "People dictate entries loosely, in English, Malay or a mix (Manglish), and speech-to-text mishears words. A wish, plan, request or to-do (\"I want to…\", \"I need to…\", \"add…\", \"remind me to…\") is still an entry for the app or table it is about, and so is a rambling or half-misheard sentence with fillers (uh, um, lah). A statement about money (an amount spent, paid, received, saved, owed or billed: \"Jeff owes me 1000 ringgit\", \"invoice for the logo\", \"5 ringgit for the bicycle\") is an entry for the table that records that kind of money, even without a verb like \"add\". When the entry names an app, a table or its subject (\"for my work tasks\", \"in notes\", \"for the gym\", \"invoice\"), follow it, even if the name is misheard or approximate.";

/** "None of these" for a table question: narrow, and never for an amount of money about the table's subject. */
const noneFor = (appName: string) => ({
  what: `Only when the entry is not meant to be kept in ${appName} at all: small talk, a question to the assistant, or a subject the app is not about.`,
  not: "Never just because the entry is short, informal, misheard in places, or states a fact (\"X owes me 1000\", \"10 ringgit for coffee\") instead of asking to save it.",
});

/**
 * The questions, all answered in ONE request (Jev evaluates them in parallel):
 *   app              which app, from each app's name, description and tables (only when several apps are in play)
 *   table:<app>      which table within that app, or none (always; with one table it is a yes/no gate)
 *   label:<t>:<f>    the value of every choice field of every table, or "not mentioned"
 * Only the answers on the chosen path are used; all are stored.
 *
 * "None of these" is defined narrowly on purpose: offered as "not a data entry at all", it absorbed every to-do phrased
 * as a wish ("I want to add…"), which is how people dictate tasks and notes (2026-10-05, 94% none for a work task), and
 * plain money statements ("Jeff owes me 1000 ringgit… invoice": Invoices 0.42 vs none 0.58, 2026-10-06).
 *   pick:<role>      which parsed amount / date is THE one, only when the parsers found several (see `parsed`)
 *   intent           ingest | query | ingest_and_query | correction | other, the voice agent's own question
 *                    (src/lib/ingest/intent.ts): anything but adding data, when Jev is sure, is handed off to the agent
 */
export function buildQuestions(apps: AppCtx[], parsed?: ParsedValues): Record<string, ChoiceQuestion> {
  const q: Record<string, ChoiceQuestion> = {};
  // Same request, answered in parallel with routing: no extra latency (docs/architecture/capture-pipeline.md, "Intent & handoff").
  q.intent = intentQuestion(LOOSE);
  if (apps.length > 1) {
    const criteria: ChoiceQuestion["criteria"] = {};
    for (const a of apps) {
      criteria[a.key] = { app: a.app.name, about: a.app.description, records: a.tables.map(records) };
    }
    criteria[NONE] = {
      what: "Only for speech that is not meant to be kept in any of these apps: small talk, a question to the assistant, or a subject none of the apps is about.",
      not: "Never for an entry about one of the apps' subjects just because it is phrased as a wish, a request, a to-do or a plain statement (\"X owes me 1000\"), or is partly misheard.",
    };
    q.app = { type: "choice", instructions: `Which of the person's apps should this spoken or typed entry be saved into? ${LOOSE}`, criteria };
  }
  for (const a of apps) {
    const criteria: ChoiceQuestion["criteria"] = {};
    for (const x of a.tables) criteria[x.key] = records(x);
    criteria[NONE] = noneFor(a.app.name);
    q[`table:${a.key}`] = {
      type: "choice",
      instructions:
        a.tables.length > 1
          ? `If this entry is for the ${a.app.name} app, which table should it be saved into? Choose the table whose entries the person is adding: a new item (a new task, purchase, workout, note) goes to the table that records such items, not to a table of details about existing ones. ${LOOSE}`
          : `Is this entry something to keep in the "${a.tables[0].col.label}" table of the ${a.app.name} app? ${LOOSE}`,
      criteria,
    };
    for (const x of a.tables) {
      for (const f of x.col.fields) {
        if (f.type !== "select" || !f.options.choices?.length) continue;
        const opts: ChoiceQuestion["criteria"] = {};
        for (const ch of f.options.choices) opts[ch.value] = ch.description ? `${ch.label}: ${ch.description}` : ch.label;
        opts[UNKNOWN] = "The entry gives no information about this.";
        q[`label:${x.key}:${f.key}`] = {
          type: "choice",
          instructions: `If this entry is a "${x.col.label}" entry, what is its ${f.label}?${f.description ? ` (${f.description})` : ""}`,
          criteria: opts,
        };
      }
    }
  }
  // Several amounts or dates in one entry: which one is THE amount / date, asked in the same request so the fast path
  // can fill the field without a model call. The candidates are the parsers' (src/lib/ingest/parse.ts), as in the
  // voice agent's router (agent/router/questions.ts).
  for (const role of ["amount", "date"] as const) {
    const list = (parsed?.candidates ?? []).filter((c) => c.role === role).slice(0, MAX_OPTIONS);
    if (list.length < 2) continue;
    q[`pick:${role}`] = {
      type: "choice",
      instructions:
        role === "amount"
          ? "Several amounts were said. Which one is the amount of the entry (the price paid, received or owed), not a quantity or a total of something else? When they are prices of different things and none is singled out, no option is better than another."
          : "Several dates were said. Which one is when the entry happened (or is due)?",
      criteria: Object.fromEntries(list.map((c) => [c.key, describeCandidate(c)])),
    };
  }
  return q;
}

/** Jev's Choice limit is 255 options. */
const MAX_OPTIONS = 255;

function describeCandidate(c: Candidate): string {
  return `${c.role} ${c.value}${c.unit ? ` (${c.unit})` : ""}, said as "${c.text}"`;
}
