// The words of one widget row, from the config's field keys and the collection's fields: an entry's title, its grey
// detail line ("Food · Cash", "Chest · 6 exercises") and the value at its end ("RM 9.50", "48 min"); a to-do's title.
// Pure, so Home's band (features/home/today.ts) and the app page's lists word a row the same way.
import { APP_TZ, localDate } from "@storelah/shared/clock";
import { formatValue } from "@storelah/shared/format";
import type { TableRow } from "@storelah/shared/records/component-data";
import type { WidgetConfig } from "@storelah/shared/registry/types/widget";
import type { ItemRow } from "@storelah/shared/widgets/data";

import type { Collection } from "../views/view";
import { valueText } from "./format";

type ColShape = Pick<Collection, "dateFieldKey" | "fields">;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A stored date or datetime as its day in the app zone (YYYY-MM-DD); null for none or one that is not a date. */
export function dayOf(value: unknown): string | null {
  if (typeof value !== "string" || value === "") return null;
  if (DAY.test(value)) return value;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : localDate(APP_TZ, d);
}

export type EntryLine = { id: string; title: string; meta: string; trailing: string; day: string | null };

/** "6 exercises" (one "exercise"): the related count's words from its plural label. */
export function countWords(n: number, label: string): string {
  return `${n} ${n === 1 ? label.replace(/s$/, "") : label}`;
}

/**
 * An entry's line: its title field, its detail fields (and the related collection's count on its day: keyed by the
 * entry's id, else by its day) and its trailing value.
 */
export function entryLine(
  row: Pick<TableRow, "id" | "data">,
  cfg: Pick<WidgetConfig, "titleField" | "metaFields" | "trailingField" | "dateField" | "related">,
  col: ColShape,
  related?: Record<string, number>,
): EntryLine {
  const field = (k: string | undefined) => (k ? col.fields.find((f) => f.key === k) : undefined);
  const day = dayOf(row.data[cfg.dateField ?? col.dateFieldKey ?? ""]);
  const meta = (cfg.metaFields ?? []).map((k) => valueText(row.data[k], field(k))).filter(Boolean);
  const count = related ? (related[row.id] ?? (day ? related[day] : undefined)) : undefined;
  if (cfg.related && count) meta.push(countWords(count, cfg.related.label));
  return {
    id: row.id,
    title: valueText(row.data[cfg.titleField ?? ""], field(cfg.titleField)) || "Untitled",
    meta: meta.join(" · "),
    trailing: cfg.trailingField ? valueText(row.data[cfg.trailingField], field(cfg.trailingField)) : "",
    day,
  };
}

/** A to-do's title as its title field writes it. */
export function itemTitle(item: Pick<ItemRow, "title">, cfg: Pick<WidgetConfig, "titleField">, col: ColShape): string {
  const field = cfg.titleField ? col.fields.find((f) => f.key === cfg.titleField) : undefined;
  return formatValue(item.title, field) || "Untitled";
}
