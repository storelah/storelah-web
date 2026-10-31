/**
 * BUILD APP · step 1 · DESIGN · user message
 * The person's own words, quoted, and today's date (a trip burndown's from / to, a goal's year need it).
 * The JSON Schema of the expected blueprint is appended by the shared JSON wrapper (PROMPTS-SHARED/JSON-REPAIR)
 * and the reply is validated and linted before use.
 */
import { localToday } from "@/lib/format";

export const designUserPrompt = (request: string, today = localToday()) => `Today is ${today}.\nDesign an app for this request:\n"""${request}"""`;

/** A kept card as the prompt shows it: its title, then the number the person may set (a limit, a goal or a cost) and its value. */
type KeptCard = { title: string; limit?: number; goal?: number; cost?: number; period?: string };

const keptCard = (k: KeptCard) => {
  const per = k.period ? ` for the ${k.period}` : "";
  const n =
    k.limit !== undefined
      ? `: limit${per} ${k.limit}`
      : k.goal !== undefined
        ? `: goal${per} ${k.goal}`
        : k.cost !== undefined
          ? `: cost${per} ${k.cost}`
          : "";
  return `- "${k.title}"${n}`;
};

/**
 * The template's cards that are not in the blueprint (its widgets: the build cannot write them) and come back on
 * their own, with the numbers the person may set through the reply's `kept`.
 */
const keptLines = (kept: KeptCard[]) => `
The template also has these cards, not in the blueprint below. They are added back on their own wherever the tables still
have their columns, so do not add components that repeat them, and no other card (burndown, goal) for the same budget or
goal over the same amount and period. Cards that measure something else are welcome: another field, one category,
another period (a goal for food alone, minutes a week, today's ceiling):
${kept.map(keptCard).join("\n")}
When the person's request names their own number for one of these (their budget, their weekly goal, what they pay for it), put
it in "kept" as {"title": <the card's title>, "limit": <number>}, {"title": <title>, "goal": <number>} or {"title": <title>,
"cost": <number>}: cards with the same limit take it together. Leave "kept" out when the request names no such number.
`;

/**
 * The same step when the conversation started from a template (/build: templates come first): the template's
 * blueprint is the starting point, `agreed` the tables and columns the person was shown last in the chat (one line per
 * table), and `request` the chat's brief of what they want changed and why. `kept` names the template's cards left out
 * of the blueprint (its widgets, which the model cannot write): they come back after the build on their own, and
 * the reply's `kept` may set their limits and goals from the person's numbers.
 */
export const designFromBaseUserPrompt = (
  request: string,
  base: { name: string; blueprint: unknown; kept?: KeptCard[] },
  agreed: string | null,
  today = localToday(),
) =>
  `Today is ${today}.
Adapt the template "${base.name}" for this person. Start from its blueprint below: keep its keys, field descriptions, components and
cards wherever they still fit, and change only what the request and the agreed tables need. Remove or rewire every component that reads a
column you removed or renamed, and add the cards the person's rules need. The same limits and rules apply as for a new app.
${base.kept?.length ? keptLines(base.kept) : ""}${agreed ? `\nThe person agreed to exactly these tables and columns (keep their names, types and choices as listed, and nothing more):\n${agreed}\n` : ""}
Their request, from the conversation:
"""${request}"""

Template blueprint:
${JSON.stringify(base.blueprint)}`;
