/**
 * Page-level filters: the filter chips above an app's overview. They live in the URL, so a filtered view is a link
 * and a server render, never client state.
 *
 * URL format, repeatable:  ?f=<fieldKey>:<value>  or  ?f=<collectionKey>.<fieldKey>:<value>
 *  - a bare field key applies to every collection of the app that has a select or boolean field of that key;
 *    the qualified form applies to that one collection only;
 *  - the value is a select field's choice `value` (not its label), or "true" / "false" for a boolean field;
 *    everything after the first ":" is the value, so a value may itself contain ":";
 *  - the same field given twice matches either value (OR); different fields must all match (AND).
 * Anything that does not resolve (unknown collection or field, another field type, a value that is not one of the
 * field's choices) is dropped, never an error: a stale link shows the unfiltered view.
 *
 * Each resolved filter is scoped to one collection (by id). A data loader in src/lib/records.ts applies only the
 * filters of its own collection (`pageWhere`), so a chip on "expenses" never empties a card about "income".
 *
 * Shared by server and client: no database access here.
 */
import type { FieldLike } from "../domain/dto";

/** The search param that carries the filters. */
export const PAGE_FILTER_PARAM = "f";
/** Most filters read from one URL; the rest are ignored. */
export const MAX_PAGE_FILTERS = 8;

export type PageFilter = {
  /** The collection the filter narrows: its id (what loaders compare) and its key (what the URL names). */
  collectionId: string;
  collection: string;
  field: string;
  kind: "select" | "boolean";
  /** Matched as OR. select: choice values; boolean: "true" and/or "false" ("false" also matches an empty value). */
  values: string[];
};

/**
 * Whether a yes or no field's stored value reads as yes. Only `true` does: one never set, or null, is no, wherever a yes
 * or no is read: a filter chip ("false" matches it), a card's or Claude's filter (src/lib/records.ts filterSql), a
 * grouping (bucketValueSql: "true" or "false"), Data's words ("Yes") and order, the voice agent's tools
 * (agent/llm/tools.ts) and a template's preview of each. So `done eq false`, `done neq true` and the "false" group of a
 * count by done are the same rows.
 */
export const isYes = (value: unknown): boolean => value === true;

/** What parsing needs of a collection: structural, so the web's CollectionWithFields and the Expo app's DTOs both fit. */
export type FilterCollection = { id: string; key: string; fields: Pick<FieldLike, "key" | "type" | "options">[] };

type Cols = FilterCollection[];

const KEY = /^[a-z][a-z0-9_]*$/;

/** The raw `f` search param (one value or many) as resolved, validated filters. One entry per (collection, field). */
export function parsePageFilters(raw: string | string[] | undefined | null, collections: Cols): PageFilter[] {
  const items = (Array.isArray(raw) ? raw : raw ? [raw] : []).slice(0, MAX_PAGE_FILTERS);
  const out = new Map<string, PageFilter>();
  for (const item of items) {
    const sep = item.indexOf(":");
    if (sep <= 0) continue;
    const target = item.slice(0, sep);
    const value = item.slice(sep + 1);
    const dot = target.indexOf(".");
    const colKey = dot >= 0 ? target.slice(0, dot) : null;
    const fieldKey = dot >= 0 ? target.slice(dot + 1) : target;
    if (!KEY.test(fieldKey) || (colKey !== null && !KEY.test(colKey))) continue;
    for (const col of collections) {
      if (colKey !== null && col.key !== colKey) continue;
      const field = col.fields.find((f) => f.key === fieldKey);
      if (!field) continue;
      let kind: PageFilter["kind"];
      if (field.type === "boolean" && (value === "true" || value === "false")) kind = "boolean";
      else if (field.type === "select" && (field.options.choices ?? []).some((c) => c.value === value)) kind = "select";
      else continue;
      const id = `${col.id}:${fieldKey}`;
      const existing = out.get(id);
      if (existing) {
        if (!existing.values.includes(value)) existing.values.push(value);
      } else {
        out.set(id, { collectionId: col.id, collection: col.key, field: fieldKey, kind, values: [value] });
      }
    }
  }
  return [...out.values()];
}

/** The filters that apply to one collection. */
export function filtersFor(collectionId: string, filters: PageFilter[] | undefined): PageFilter[] {
  return (filters ?? []).filter((f) => f.collectionId === collectionId);
}

/** Filters back to `f` values (qualified form), e.g. to build a chip's link: `params.append(PAGE_FILTER_PARAM, v)` for each. */
export function pageFilterParams(filters: PageFilter[]): string[] {
  return filters.flatMap((f) => f.values.map((v) => `${f.collection}.${f.field}:${v}`));
}

/**
 * A stable text of the filters on one collection ("" when none). Part of a data card's Suspense key, so a card
 * re-streams (shows its skeleton, then the new numbers) when its own collection's filters change, and only then.
 */
export function pageFilterKey(collectionId: string, filters: PageFilter[] | undefined): string {
  return filtersFor(collectionId, filters)
    .map((f) => `${f.field}=${[...f.values].sort().join("|")}`)
    .sort()
    .join("&");
}

/**
 * A figure's `only` (summary_card, goal, streak: registry/module.ts ONLY_PROPS) as a filter on its own collection, for
 * the loaders to AND in with the page's chips. A select's values are kept as written (entries may still hold a choice
 * removed since); a boolean keeps "true" / "false". No `only`, or a field that is no longer a select or boolean, gives
 * no filter.
 */
export function onlyFilters(col: FilterCollection, only: { field: string; values: string[] } | undefined): PageFilter[] {
  if (!only) return [];
  const field = col.fields.find((f) => f.key === only.field);
  if (field?.type !== "select" && field?.type !== "boolean") return [];
  const values = field.type === "boolean" ? only.values.filter((v) => v === "true" || v === "false") : only.values;
  return values.length ? [{ collectionId: col.id, collection: col.key, field: field.key, kind: field.type, values }] : [];
}
