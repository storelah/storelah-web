/**
 * The pure half of prompt -> app: the Blueprint a build produces (collections, fields, components), its JSON Schema and
 * the semantic lint over the registry's rules. The web app's src/lib/ai/blueprint.ts adds the LLM call and the INSERTs;
 * template specs (../templates/spec.ts) extend this schema.
 */
import { Type, type Static } from "@sinclair/typebox";
import { APP_ICON_KEYS, ICON_COLOR_KEYS } from "../app/app-icons";
import { FIELD_TYPES } from "../domain/enums";
import { MAX_TABLES_PER_APP } from "../domain/limits";
import { BUILDER_TYPES } from "../registry/components";
import { lintCollections, lintComponent, lintPage, type ConfigValidator } from "../registry/rules";

const Key = Type.String({ minLength: 1, maxLength: 64, pattern: "^[a-z][a-z0-9_]*$" });

export const BlueprintSchema = Type.Object(
  {
    app: Type.Object(
      {
        /** Shown under the app's icon every day: one or two words. */
        name: Type.String({ minLength: 1, maxLength: 24 }),
        slug: Type.String({ minLength: 1, maxLength: 40, pattern: "^[a-z][a-z0-9-]*$" }),
        description: Type.String({ maxLength: 300 }),
        icon: Type.Optional(Type.Union(APP_ICON_KEYS.map((k) => Type.Literal(k)))),
        iconColor: Type.Optional(Type.Union(ICON_COLOR_KEYS.map((k) => Type.Literal(k)))),
      },
      { additionalProperties: false },
    ),
    collections: Type.Array(
      Type.Object(
        {
          key: Key,
          label: Type.String({ minLength: 1, maxLength: 60 }),
          description: Type.String({ minLength: 1, maxLength: 300 }),
          fields: Type.Array(
            Type.Object(
              {
                key: Key,
                label: Type.String({ minLength: 1, maxLength: 60 }),
                type: Type.Union(FIELD_TYPES.map((f) => Type.Literal(f))),
                // What the value is, in one line: the hint the capture's EXTRACT model fills the field from. Never
                // empty (fields.description has a check constraint), so a build without one gets the repair turn.
                description: Type.String({ minLength: 1, maxLength: 200 }),
                options: Type.Object(
                  {
                    choices: Type.Optional(
                      Type.Array(
                        Type.Object(
                          {
                            value: Type.String({ minLength: 1, maxLength: 40, pattern: "^[a-z0-9_]+$" }),
                            label: Type.String({ minLength: 1, maxLength: 60 }),
                            description: Type.Optional(Type.String({ maxLength: 160 })),
                          },
                          { additionalProperties: false },
                        ),
                        { maxItems: 30 },
                      ),
                    ),
                    unit: Type.Optional(Type.String({ maxLength: 20 })),
                    currency: Type.Optional(Type.String({ minLength: 3, maxLength: 3 })),
                    defaultNow: Type.Optional(Type.Boolean()),
                    // A text field that holds a 24-hour "HH:MM" only (To-do's time, round 93: FieldOptions.clock).
                    clock: Type.Optional(Type.Boolean()),
                  },
                  { additionalProperties: false },
                ),
              },
              { additionalProperties: false },
            ),
            { minItems: 1, maxItems: 30 },
          ),
        },
        { additionalProperties: false },
      ),
      { minItems: 1, maxItems: MAX_TABLES_PER_APP },
    ),
    components: Type.Array(
      Type.Object(
        {
          type: Type.Union(BUILDER_TYPES.map((t) => Type.Literal(t))),
          version: Type.Integer({ minimum: 1 }),
          title: Type.String({ minLength: 1, maxLength: 60 }),
          config: Type.Object({}, { additionalProperties: true }),
        },
        { additionalProperties: false },
      ),
      { minItems: 1, maxItems: 20 },
    ),
  },
  { additionalProperties: false },
);

export type Blueprint = Static<typeof BlueprintSchema>;

/**
 * Semantic checks the JSON Schema cannot express, all from the registry's rules (../registry/rules.ts): the
 * collections (keys, choices, a date field, the product limits, no blank field description), each component (version,
 * schema, collection, its module's lint) and the page across components (colour cards, filter chips, the card budget,
 * a form per collection). `validateConfig` is the schema check (default: the validator seam's strict validator; the
 * web passes Ajv).
 */
export function lintBlueprint(bp: Blueprint, validateConfig?: ConfigValidator): string[] {
  const collections = new Map(bp.collections.map((c) => [c.key, c]));
  const where = (i: number) => `components[${i}] (${bp.components[i].type})`;
  // The schema's minLength lets a description of only spaces through; it says nothing to the EXTRACT model either.
  const blankContexts = bp.collections.flatMap((c) =>
    c.fields
      .filter((f) => !f.description.trim())
      .map((f) => `collection ${c.key}, field ${f.key}: write a one-line description of what its value is`),
  );
  return [
    ...lintCollections(bp.collections),
    ...blankContexts,
    ...bp.components.flatMap((comp, i) => lintComponent(comp, collections, where(i), validateConfig)),
    ...lintPage(bp.components, collections, where),
  ];
}
