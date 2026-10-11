/**
 * The data side of the list components (src/lib/registry/lists.ts): one async Server Component each, run behind its
 * own Suspense boundary by the Renderer like every other data card. Each calls its loader with the page filters of
 * its own collection (`filters`), so the cards narrow when the filter chips change the URL.
 */
import type { CollectionWithFields } from "@/lib/apps";
import { localToday } from "@/lib/format";
import { groupedRows, seriesData, upcomingRows, type SeriesPoint } from "@/lib/records";
import { fieldValuesById } from "@/lib/records-lists";
import { KANBAN_DEFAULTS, UPCOMING_DEFAULTS, type FilterChipsConfig, type KanbanConfig, type UpcomingConfig } from "@/lib/registry/lists";
import { cardFill } from "./color-card";
import { FilterChips, type FilterChoice } from "./FilterChips";
import { KanbanComponent } from "./KanbanComponent";
import { load, type DataProps } from "./Renderer";
import { UpcomingComponent } from "./UpcomingComponent";

const fieldOf = (col: CollectionWithFields, key: string | undefined) => (key ? col.fields.find((f) => f.key === key) : undefined);

/**
 * The choices of a select or boolean field as chips/columns: a select's choices in order; a boolean's Yes/No, named
 * after the field ("Paid" / "Not paid").
 */
function choicesOf(col: CollectionWithFields, key: string): FilterChoice[] {
  const field = fieldOf(col, key);
  if (!field) return [];
  if (field.type === "boolean") return [{ value: "true", label: field.label }, { value: "false", label: `Not ${field.label.toLowerCase()}` }];
  return (field.options.choices ?? []).map((c) => ({ value: c.value, label: c.label }));
}

/**
 * Series points (labelled by choice label, by seriesData) back to stored values. A boolean's buckets are its raw
 * "true"/"false"; an empty value is "(none)". `asFilter`: as a boolean filter
 * counts them, where "false" also matches an empty value.
 */
function byValue(col: CollectionWithFields, key: string, points: SeriesPoint[], asFilter = false): Record<string, number> {
  const field = fieldOf(col, key);
  const valueOf = new Map((field?.options.choices ?? []).map((c) => [c.label, c.value]));
  const out: Record<string, number> = {};
  for (const p of points) {
    const v = valueOf.get(p.label) ?? p.label;
    out[v] = (out[v] ?? 0) + p.value;
  }
  if (asFilter && field?.type === "boolean" && out["(none)"]) {
    out.false = (out.false ?? 0) + out["(none)"];
    delete out["(none)"];
  }
  return out;
}

export function UpcomingData({ tenantId, col, comp, config, filters, colors }: DataProps<UpcomingConfig> & { colors?: string[] }) {
  const today = localToday();
  const subtitleField = fieldOf(col, config.subtitleField);
  return load(
    comp.title,
    async () => {
      const rows = await upcomingRows(
        tenantId,
        col,
        {
          dateField: config.dateField,
          titleField: config.titleField,
          statusField: config.statusField,
          doneValue: config.doneValue,
          overdueDays: config.overdueDays ?? UPCOMING_DEFAULTS.overdueDays,
          limit: config.limit ?? UPCOMING_DEFAULTS.limit,
        },
        filters,
      );
      if (!subtitleField) return rows;
      const subs = await fieldValuesById(tenantId, col, rows.map((r) => r.id), subtitleField.key);
      return rows.map((r) => ({ ...r, subtitle: subs.get(r.id) }));
    },
    (rows) => (
      <UpcomingComponent
        title={comp.title}
        today={today}
        rows={rows}
        titleField={fieldOf(col, config.titleField)}
        subtitleField={subtitleField}
        statusField={fieldOf(col, config.statusField)}
        allDone={config.doneValue != null}
        fill={cardFill(config.card, colors)}
      />
    ),
  );
}

export function KanbanData({ tenantId, col, comp, config, filters, colors }: DataProps<KanbanConfig> & { colors?: string[] }) {
  const sumField = fieldOf(col, config.sumField);
  return load(
    comp.title,
    () =>
      Promise.all([
        groupedRows(tenantId, col, { groupField: config.groupField, perGroup: config.perColumn ?? KANBAN_DEFAULTS.perColumn, order: config.order }, filters),
        sumField
          ? seriesData(tenantId, col, { x: { field: config.groupField, bucket: "value" }, y: { aggregate: "sum", field: sumField.key }, order: "choice" }, filters)
          : Promise.resolve(null),
      ]),
    ([groups, sums]) => (
      <KanbanComponent
        title={comp.title}
        groups={groups}
        sums={sums ? byValue(col, config.groupField, sums) : undefined}
        titleField={fieldOf(col, config.titleField)}
        subtitleField={fieldOf(col, config.subtitleField)}
        amountField={fieldOf(col, config.amountField)}
        dateField={fieldOf(col, config.dateField)}
        sumField={sumField}
        fill={cardFill(config.card, colors)}
      />
    ),
  );
}

/**
 * The chips' selection comes from `filters` (this collection's, already validated). The counts ignore this field's
 * own filter (otherwise picking "Food" would show every other chip at 0) but honour the other filters on the
 * collection, so they always say what tapping a chip would show.
 */
export function FilterChipsData({ tenantId, col, comp, config, filters }: DataProps<FilterChipsConfig>) {
  const active = filters.find((f) => f.field === config.field)?.values ?? [];
  const others = filters.filter((f) => f.field !== config.field);
  return load(
    comp.title,
    () =>
      config.counts === false
        ? Promise.resolve(null)
        : seriesData(tenantId, col, { x: { field: config.field, bucket: "value" }, y: { aggregate: "count" }, order: "choice" }, others),
    (points) => (
      <FilterChips
        title={comp.title}
        collection={col.key}
        field={config.field}
        choices={choicesOf(col, config.field)}
        active={active}
        counts={points ? byValue(col, config.field, points, true) : undefined}
      />
    ),
  );
}
