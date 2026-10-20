/**
 * The one Jev request per turn: its `state` (the conversation so far, the pending question, the last saved entry and
 * the new utterance) and every Choice question the router could need, asked speculatively so no second round trip is
 * ever made. Jev answers all questions in parallel; `decideRoute` only reads the ones on the path it takes.
 *
 *   intent                  ingest | query | ingest_and_query | correction | other
 *   table                   every table (t0, t1, …) + none_fits; also read as the target of "that should be groceries"
 *   label:<table>:<field>   the value of every select field of every table, + not_mentioned
 *   answers_pending         yes | no, only while a clarifying question is waiting
 *   correction_kind         undo | change_value | move_table, only when a saved entry exists to correct
 *   pick:<role>             which parsed candidate is THE amount / THE date, only when several were found
 *
 * Wording follows the capture pipeline's questions (src/prompts/PROMPTS-INGEST-DATA/DECIDE/questions.ts), including its
 * lesson that "none" must be defined narrowly or it absorbs every to-do phrased as a wish.
 */
import type { ChoiceQuestion } from "@/lib/ai/jev";
import type { Field } from "@/lib/db/schema";
import { placeWords } from "@storelah/shared/location";
import { promptValue } from "@/lib/ingest/memory";
import { CORRECTION_KINDS, INTENTS, NONE_FITS, NOT_MENTIONED, type Candidate, type Intent, type ParsedValues, type SchemaSnapshot, type TableCtx, type TurnState } from "../contracts";

/** Jev's Choice limit is 255 options. */
const MAX_OPTIONS = 255;

const LOOSE =
  "People dictate entries loosely, in English, Malay or a mix of both (Manglish), with fillers (uh, um, lah) and slang (\"bucks\" and \"hinggit\" mean ringgit, \"makan\" is eating, \"grab\" is a ride, \"barang dapur\" is groceries). A wish, plan, request or to-do (\"I want to…\", \"I need to…\", \"add…\", \"remind me to…\") is still an entry for the table it is about. When the entry names an app, a table or its subject (\"for my work tasks\", \"in notes\", \"for the gym\"), follow it, even if the name is misheard or approximate.";

const INTENT_CRITERIA: Record<Intent, ChoiceQuestion["criteria"][string]> = {
  ingest: {
    what: "Adds a new entry to keep: money spent or received, a workout, a task or to-do, a note, an item to buy, a book read. Also a short reply that only gives a detail the agent just asked for (\"40\", \"the first one\", \"expenses\").",
    examples: ["lunch twelve ringgit", "grab ke office RM15", "lari 5km pagi tadi", "remind me to call mum", "add eggs to the grocery list"],
  },
  query: {
    what: "Asks about entries already saved (totals, lists, when, how much, how many) or asks the assistant a question, without adding anything.",
    examples: ["how much did I spend on food this week", "berapa belanja semalam", "what's on my to-do list"],
  },
  ingest_and_query: {
    what: "Adds a new entry AND asks a question in the same breath.",
    examples: ["lunch 12 ringgit, how much have I spent today?", "log a 5k run, how many runs this month?"],
  },
  correction: {
    what: "Fixes or undoes the entry the agent saved just before: a different value, removing it, or putting it in another table. Only when an entry was saved before in this conversation.",
    examples: ["no, it was 50", "undo that", "padam", "salah, 15 ringgit", "that should be groceries", "move it to income"],
  },
  other: {
    what: "Anything else: greetings, thanks, small talk, talking to someone else, an unfinished or unintelligible fragment.",
    examples: ["hello", "thanks", "okay", "can you hear me"],
  },
};

const CORRECTION_CRITERIA: Record<(typeof CORRECTION_KINDS)[number], string> = {
  undo: "Remove the last saved entry entirely (undo, delete, cancel, never mind, padam, buang, tak jadi).",
  change_value: "Keep the entry but change one of its values: the amount, the date, a category, a quantity (\"no, 50\", \"it was yesterday\", \"category transport\").",
  move_table: "Keep the entry but move it to a different table (\"that should be groceries\", \"put it in income instead\").",
};

/** What a table records, for a decision model: name, app, description and the fields an entry fills. */
export function describeTable(t: TableCtx): string {
  return `${t.label} (${t.app.name} app): ${t.description} Each entry has: ${t.fields.map((f) => f.label).join(", ")}.`;
}

function weekday(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/**
 * A value as the router reads it: text quoted, a place by its words, quoted too (never "[object Object]" or its
 * coordinates; speakValue in agent/llm/tools.ts reads it the same way), anything else as it is stored.
 */
export function valueWords(v: unknown, field?: Pick<Field, "type">): string {
  if (field?.type === "location") {
    const words = placeWords(v);
    return words ? promptValue(words) : "";
  }
  return promptValue(v);
}

function summarize(table: TableCtx | undefined, data: Record<string, unknown>): string {
  const parts = Object.entries(data)
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .flatMap(([k, v]) => {
      const field = table?.fields.find((f) => f.key === k);
      const words = valueWords(v, field);
      // Nothing to say (a place with no name): the field is left out, never printed as numbers or "".
      return words ? [`${field?.label ?? k} ${words}`] : [];
    });
  return `${table?.label ?? "unknown table"}${parts.length ? `: ${parts.join(", ")}` : ""}`;
}

function describeCandidate(c: Candidate): string {
  return `${c.role} ${c.value}${c.unit ? ` (${c.unit})` : ""}, said as "${c.text}"`;
}

/**
 * The Jev state: short, factual, with the new utterance last and clearly marked so the questions are answered about
 * it, not about the history.
 */
export function routerState(schema: SchemaSnapshot, turn: TurnState, parsed: ParsedValues): string {
  const lines: string[] = [`Today is ${weekday(turn.today)} ${turn.today}.`];
  if (turn.history.length) {
    lines.push("Conversation so far:");
    for (const h of turn.history) lines.push(`${h.role === "user" ? "User" : "Agent"}: ${h.text}`);
  }
  if (turn.last) {
    const t = schema.tables.find((x) => x.key === turn.last!.tableKey);
    lines.push(`Entry the agent saved last: ${summarize(t, turn.last.data)}.`);
  }
  if (turn.pending) {
    const p = turn.pending;
    const t = p.tableKey ? schema.tables.find((x) => x.key === p.tableKey) : undefined;
    const offered = p.candidateKeys.map((k) => schema.tables.find((x) => x.key === k)?.label).filter(Boolean);
    lines.push(
      `Waiting for an answer: about the entry "${p.transcript}" the agent asked "${p.question}"${t ? ` (table ${t.label}${p.missing.length ? `, missing ${p.missing.join(", ")}` : ""})` : offered.length ? ` (offered: ${offered.join(", ")})` : ""}.`,
    );
  }
  if (parsed.candidates.length) lines.push(`Values found in the new utterance: ${parsed.candidates.map(describeCandidate).join("; ")}.`);
  lines.push(`NEW UTTERANCE (answer every question about this): "${turn.transcript}"`);
  return lines.join("\n");
}

export function buildRouterQuestions(schema: SchemaSnapshot, turn: TurnState, parsed: ParsedValues): Record<string, ChoiceQuestion> {
  const q: Record<string, ChoiceQuestion> = {};

  q.intent = {
    type: "choice",
    instructions: `What is the person doing with the new utterance? ${LOOSE}`,
    criteria: Object.fromEntries(INTENTS.map((i) => [i, INTENT_CRITERIA[i]])),
  };

  const tables: ChoiceQuestion["criteria"] = {};
  for (const t of schema.tables.slice(0, MAX_OPTIONS - 1)) tables[t.key] = describeTable(t);
  tables[NONE_FITS] = {
    what: "Only when the utterance adds nothing to any of these tables: a question, small talk, or a subject none of the tables is about.",
    not: "Never for an entry about one of the tables' subjects just because it is phrased loosely, as a wish, a request or a to-do.",
  };
  q.table = {
    type: "choice",
    instructions: `Which table is the new utterance about? For a new entry: the table it should be saved into (a new purchase, workout, task, note or item goes to the table that records such items; money already spent goes to expenses, things still to buy go to a shopping list). For a reply to the agent's question: the table the reply picks. For a correction that moves the last entry: the table it should move to. ${LOOSE}`,
    criteria: tables,
  };

  for (const t of schema.tables) {
    for (const f of t.fields) {
      if (f.type !== "select" || !f.options.choices?.length) continue;
      const opts: ChoiceQuestion["criteria"] = {};
      for (const ch of f.options.choices.slice(0, MAX_OPTIONS - 1)) opts[ch.value] = ch.description ? `${ch.label}: ${ch.description}` : ch.label;
      opts[NOT_MENTIONED] = "The utterance gives no information about this.";
      q[`label:${t.key}:${f.key}`] = {
        type: "choice",
        // Asked about the NEW utterance only: with the last entry in the state, "the category should be transport" was
        // answered with the last entry's own category (food 0.57) until the question said so (2026-10-05 eval, cor-9).
        instructions: `What ${f.label} does the new utterance give for a "${t.label}" entry?${f.description ? ` (${f.description})` : ""} Judge the new utterance only, not the earlier entries; when it corrects the last entry, the corrected value it states.`,
        criteria: opts,
      };
    }
  }

  if (turn.pending) {
    q.answers_pending = {
      type: "choice",
      instructions: `The agent just asked "${turn.pending.question}". Is the person answering the agent's last clarifying question with the new utterance?`,
      criteria: {
        yes: "Yes: it gives the missing detail, picks one of the offered tables, or confirms (\"yes\", \"the first one\", \"40\", \"expenses\").",
        no: "No: it is a new, unrelated entry, a question, or something else.",
      },
    };
  }

  if (turn.last) {
    q.correction_kind = {
      type: "choice",
      instructions: "If the person is correcting the entry the agent saved last, what kind of correction is it?",
      criteria: { ...CORRECTION_CRITERIA },
    };
  }

  for (const role of ["amount", "date"] as const) {
    const list = parsed.candidates.filter((c) => c.role === role).slice(0, MAX_OPTIONS - 1);
    if (list.length < 2) continue;
    q[`pick:${role}`] = {
      type: "choice",
      instructions:
        role === "amount"
          ? "Several amounts were said. Which one is the amount of the entry (the price paid or received), not a quantity or a total of something else? When they are prices of different things and none is singled out, no option is better than another."
          : "Several dates were said. Which one is when the entry happened (or is due)?",
      criteria: Object.fromEntries(list.map((c) => [c.key, describeCandidate(c)])),
    };
  }

  return q;
}
