/**
 * INGEST DATA · PICK · user message
 * The candidates (key, table, app, when added, values by field label) and the words. Built in src/lib/ai/pipeline.ts
 * findEntry from the newest entries of the tables DECIDE ranked first and the entries sharing the words (30 days), and
 * the newest rows of every locked table, whatever their age.
 */
export type PickCandidate = { key: string; table: string; app: string; added: string; values: [label: string, value: unknown][] };

/** A name on one line: an app's, a table's or a field's label never starts a line of its own. */
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * Each value JSON-encoded, as CHANGE's prompt has them: an entry's words (a newline, `"""`) stay inside their quotes
 * and can never read as another candidate's line or as the change itself.
 */
export const pickUserPrompt = (candidates: readonly PickCandidate[], transcript: string) =>
  `Entries:\n${candidates
    .map((c) => `- ${c.key}: ${oneLine(c.app)} › ${oneLine(c.table)}, added ${c.added}: ${c.values.map(([l, v]) => `${oneLine(l)}: ${JSON.stringify(v)}`).join("; ")}`)
    .join("\n")}\n\nThe change: """${transcript}"""`;
