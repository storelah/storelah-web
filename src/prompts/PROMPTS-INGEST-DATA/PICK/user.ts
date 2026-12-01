/**
 * INGEST DATA · PICK · user message
 * The candidates (key, table, app, when added, values by field label) and the words. Built in src/lib/ai/pipeline.ts
 * findEntry from the newest entries of the tables DECIDE ranked first and the entries sharing the words (30 days), and
 * the newest rows of every locked table, whatever their age.
 */
export type PickCandidate = { key: string; table: string; app: string; added: string; values: [label: string, value: unknown][] };

export const pickUserPrompt = (candidates: readonly PickCandidate[], transcript: string) =>
  `Entries:\n${candidates
    .map((c) => `- ${c.key}: ${c.app} › ${c.table}, added ${c.added}: ${c.values.map(([l, v]) => `${l}: ${typeof v === "string" ? v : JSON.stringify(v)}`).join("; ")}`)
    .join("\n")}\n\nThe change: """${transcript}"""`;
