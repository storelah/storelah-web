/**
 * filter_chips: the chips and how many entries each matches. Live, the selection comes from the page filters (this
 * collection's, already validated) and the chips rewrite the URL; in a preview they are drawn inert.
 */
import { seriesData } from "@/lib/records";
import { previewFilterChips } from "@/lib/templates/preview-data";
import { FilterChips, LocalFilterChips, type FilterChoice } from "../FilterChips";
import { byValue, choicesOf } from "./choices";
import { defineView } from "./view";

export const filterChipsView = defineView<"filter_chips", { choices: FilterChoice[]; counts?: Record<string, number> }>("filter_chips", {
  skeleton: () => ({ lines: 1 }),
  // The chips update optimistically: they must not fall back to a skeleton on every tap.
  streamKey: "component",
  /**
   * The counts ignore this field's own filter (otherwise picking "Food" would show every other chip at 0) but honour
   * the other filters on the collection, so they always say what tapping a chip would show.
   */
  load: async ({ tenantId, col, config, filters }) => {
    const others = filters.filter((f) => f.field !== config.field);
    const points =
      config.counts === false ? null : await seriesData(tenantId, col, { x: { field: config.field, bucket: "value" }, y: { aggregate: "count" }, order: "choice" }, others);
    return { choices: choicesOf(col, config.field), counts: points ? byValue(col, config.field, points, true) : undefined };
  },
  preview: ({ table, config }) => previewFilterChips(table, config),
  render: ({ choices, counts }, { title, config, col, live }) =>
    live ? (
      <FilterChips
        title={title}
        collection={col.key}
        field={config.field}
        choices={choices}
        active={live.filters.find((f) => f.field === config.field)?.values ?? []}
        counts={counts}
      />
    ) : (
      // Drawn for real but takes no input: it would write to the URL of a page that is not there.
      <div inert className="flex min-w-0 select-none flex-col *:grow">
        <LocalFilterChips title={title} choices={choices} counts={counts} />
      </div>
    ),
});
