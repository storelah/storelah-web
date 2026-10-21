/**
 * BUILD APP · step 1 · DESIGN · user message
 * The person's own words, quoted, and today's date (a trip burndown's from / to, a goal's year need it).
 * The JSON Schema of the expected blueprint is appended by the shared JSON wrapper (PROMPTS-SHARED/JSON-REPAIR)
 * and the reply is validated and linted before use.
 */
import { localToday } from "@/lib/format";

export const designUserPrompt = (request: string, today = localToday()) => `Today is ${today}.\nDesign an app for this request:\n"""${request}"""`;

/**
 * The same step when the conversation started from a template (/build: templates come first): the template's
 * blueprint is the starting point, `agreed` the tables and columns the person was shown last in the chat (one line per
 * table), and `request` the chat's brief of what they want changed and why. `kept` names the template's cards left out
 * of the blueprint (its widgets, which the model cannot write): they come back after the build on their own.
 */
export const designFromBaseUserPrompt = (
  request: string,
  base: { name: string; blueprint: unknown; kept?: string[] },
  agreed: string | null,
  today = localToday(),
) =>
  `Today is ${today}.
Adapt the template "${base.name}" for this person. Start from its blueprint below: keep its keys, field descriptions, components and
cards wherever they still fit, and change only what the request and the agreed tables need. Remove or rewire every component that reads a
column you removed or renamed, and add the cards the person's rules need. The same limits and rules apply as for a new app.
${base.kept?.length ? `\nThe template also has these cards, not in the blueprint below: ${base.kept.map((t) => `"${t}"`).join(", ")}. They are added back on their own wherever the tables still have their columns; do not add components that repeat them.\n` : ""}${agreed ? `\nThe person agreed to exactly these tables and columns (keep their names, types and choices as listed, and nothing more):\n${agreed}\n` : ""}
Their request, from the conversation:
"""${request}"""

Template blueprint:
${JSON.stringify(base.blueprint)}`;
