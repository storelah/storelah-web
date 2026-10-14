/** form: inputs for a collection's fields, posting one record. Lives in My data (and opens from a table), not on the Overview. */
import { Type, type Static } from "@sinclair/typebox";
import { defineComponent, duplicates, Key, lintKit, omit } from "../module";

export const FormV1 = Type.Object(
  {
    collection: Key,
    /** Subset and order of field keys to show; omitted = all fields in position order. */
    fields: Type.Optional(Type.Array(Key, { maxItems: 50 })),
    submitLabel: Type.Optional(Type.String({ maxLength: 40 })),
  },
  { additionalProperties: false, description: "A form that creates one record in a collection." },
);
export type FormConfig = Static<typeof FormV1>;

export const form = defineComponent({
  type: "form",
  schema: FormV1,
  label: "Form",
  onOverview: false,
  guidance: "one per collection, so entries can be added by hand",
  lint: (cfg, col) => {
    const { errors, need } = lintKit(col);
    cfg.fields?.forEach((k) => need(k, "fields"));
    for (const k of new Set(duplicates(cfg.fields ?? []))) errors.push(`fields lists ${k} twice`);
    return errors;
  },
  fieldKeys: (cfg) => cfg.fields ?? [],
  // An empty list would be an empty form; no list means "all fields".
  onFieldRemoved: (cfg, key) => {
    if (!cfg.fields?.includes(key)) return "keep";
    const fields = cfg.fields.filter((k) => k !== key);
    return { update: fields.length ? { ...omit(cfg, "fields"), fields } : omit(cfg, "fields") };
  },
  // A form that lists its fields explicitly shows a new one too.
  onFieldAdded: (cfg, key) => (cfg.fields && !cfg.fields.includes(key) ? { ...cfg, fields: [...cfg.fields, key] } : null),
});
