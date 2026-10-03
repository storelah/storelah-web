/**
 * The `need` object every designing reply starts with (blueprint, block view, bespoke plan): the person's pain point,
 * the decision they make at a glance, and their rules with numbers. Written first so the technical design follows
 * from it (src/prompts/PROMPTS-SHARED/NEED). It is reasoning, not configuration: nothing reads it to build rows,
 * and it is logged with the run so a bad design can be traced to a misunderstood need.
 */
import { Type, type Static } from "@sinclair/typebox";

export const NeedSchema = Type.Object(
  {
    pain: Type.String({ minLength: 4, maxLength: 300 }),
    decision: Type.String({ minLength: 4, maxLength: 300 }),
    rules: Type.Array(Type.String({ minLength: 2, maxLength: 240 }), { maxItems: 6 }),
  },
  { additionalProperties: false },
);

export type Need = Static<typeof NeedSchema>;

/** The need as plain lines, for a later step's prompt. */
export const needLines = (need: Need) => [`Pain point: ${need.pain}`, `At a glance they decide: ${need.decision}`, ...need.rules.map((r) => `Rule: ${r}`)].join("\n");
