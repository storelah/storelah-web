/**
 * The pure half of the page filter chips (web: FilterChips.tsx): the chip row, what a tap selects, and the `?f=`
 * values it leaves behind. The web writes them to the URL, the Expo app to the route's `f` param; both parse them back
 * with parsePageFilters (records/filters.ts).
 */
import type { Choice } from "./choices";

export type FilterChoice = Choice;
/** A chip as drawn: "All" (value "") first, then each choice, with how many entries it matches when counts are on. */
export type FilterChipItem = FilterChoice & { n?: number };

/** The next set of values after tapping `value` ("" is All). Picking every choice is the same as All. */
export function toggleChip(active: readonly string[], value: string, all: number): string[] {
  if (value === "") return [];
  const next = active.includes(value) ? active.filter((v) => v !== value) : [...active, value];
  return next.length >= all ? [] : next;
}

/** "All" (the total of every count) and one chip per choice (0 for a choice nothing matches). */
export function chipItems(choices: FilterChoice[], counts?: Record<string, number>): FilterChipItem[] {
  const total = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : undefined;
  return [
    { value: "", label: "All", n: total },
    ...choices.map((c) => ({ ...c, n: counts ? (counts[c.value] ?? 0) : undefined })),
  ];
}

/** Whether a chip is on: "All" when nothing is picked, a choice when it is picked. */
export const chipOn = (active: readonly string[], value: string) =>
  value === "" ? active.length === 0 : active.includes(value);

/**
 * The `f` values once this field's chips are `next`: every other value kept in order, this field's values (in either
 * the qualified `<collection>.<field>:` or the bare `<field>:` form, which would otherwise keep narrowing the
 * collection) dropped, and `next` appended in the qualified form.
 */
export function chipFilterParams(
  f: readonly string[],
  collection: string,
  field: string,
  next: readonly string[],
): string[] {
  const mine = (v: string) => v.startsWith(`${collection}.${field}:`) || v.startsWith(`${field}:`);
  return [...f.filter((v) => !mine(v)), ...next.map((v) => `${collection}.${field}:${v}`)];
}
