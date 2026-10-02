/**
 * INGEST DATA · step 2 · DECIDE · the questions
 * Sent as ONE request to Jev (or, without a Jev route, rendered into the Qwen fallback prompt in
 * fallback.ts). No free text comes back: each question is answered with an option key, a probability
 * distribution over its options and a confidence.
 */
import type { listCollections } from "@/lib/apps";
import type { ChoiceQuestion } from "@/lib/ai/jev";
import type { App } from "@/lib/db/schema";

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
export function buildQuestions(apps: AppCtx[]): Record<string, ChoiceQuestion> {
  const q: Record<string, ChoiceQuestion> = {};
  if (apps.length > 1) {
    const criteria: ChoiceQuestion["criteria"] = {};
    for (const a of apps) {
      criteria[a.key] = { what: `${a.app.name}: ${a.app.description}`, tables: a.tables.map((x) => `${x.col.label} (${x.col.description})`) };
    }
    criteria[NONE] = { what: "The entry belongs to none of these apps, or is not a data entry at all." };
    q.app = { type: "choice", instructions: "Which app should this spoken or typed entry go to?", criteria };
  }
  for (const a of apps) {
    const criteria: ChoiceQuestion["criteria"] = {};
    for (const x of a.tables) {
      criteria[x.key] = { what: `${x.col.label}: ${x.col.description}`, fields: x.col.fields.map((f) => f.label).join(", ") };
    }
    criteria[NONE] = { what: `The entry is not a data entry for any table in ${a.app.name}.` };
    q[`table:${a.key}`] = {
      type: "choice",
      instructions:
        a.tables.length > 1
          ? `If this entry is for the ${a.app.name} app, which table should it be saved into?`
          : `Is this entry a "${a.tables[0].col.label}" entry for the ${a.app.name} app?`,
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
  return q;
}
