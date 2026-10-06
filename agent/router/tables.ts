/**
 * The tables a voice session can dictate into, as the router sees them. Built once per session from `listCollections`
 * (and again when the schema snapshot is reloaded); the short keys t0, t1, … are what Jev reads as option keys, so a
 * collection's uuid or key never reaches the model and the option list stays compact.
 */
import type { listCollections } from "@/lib/apps";
import type { TableCtx } from "../contracts";

type CollectionRow = Awaited<ReturnType<typeof listCollections>>[number];

/**
 * A Jev Choice question takes at most 255 options and the `table` question also offers `none_fits`, so at most 254
 * tables are routable. Beyond that the first 254 by app and position are kept: a tenant with that many tables is
 * hypothetical today, and a silent cap is better than a call the provider rejects for every turn.
 */
export const MAX_TABLES = 254;

/**
 * `requiredFieldKeys`: fields marked required (none today), plus the first currency field when `requireAmount` is on,
 * because an expense saved without its amount is the one omission worth a clarifying question.
 */
export function toTableCtx(collections: CollectionRow[], opts: { requireAmount: boolean }): TableCtx[] {
  return collections.slice(0, MAX_TABLES).map((c, i) => {
    const required = c.fields.filter((f) => f.required).map((f) => f.key);
    if (opts.requireAmount) {
      const money = c.fields.find((f) => f.type === "currency");
      if (money && !required.includes(money.key)) required.push(money.key);
    }
    return {
      key: `t${i}`,
      collectionId: c.id,
      collectionKey: c.key,
      label: c.label,
      description: c.description,
      app: { id: c.app.id, name: c.app.name, slug: c.app.slug, description: c.app.description },
      fields: c.fields,
      requiredFieldKeys: required,
    };
  });
}
