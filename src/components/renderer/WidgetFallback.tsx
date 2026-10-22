/**
 * The web's card for a `widget` (src/lib/registry/types/widget.ts): the Expo app draws widgets as their own blocks; the
 * web keeps one plain card for every kind (its title, the headline figure with its caption from the shared
 * widgetHeadline, or the first few lines of a list) so an app made from a widget template still reads on the web.
 * Nothing in here knows a template, a field or a currency: the config names the fields, the field formats its values.
 */
import type { Field } from "@/lib/db/schema";
import { Card, CardTitle, Stat } from "@/components/ui";
import { Short } from "@/components/ui/Short";
import { formatValue, shortNumber, shortValue } from "@/lib/format";
import type { WidgetConfig } from "@storelah/shared/registry/types/widget";
import type { WidgetData } from "@storelah/shared/widgets/data";
import { emptyText, expandTitle, widgetHeadline, widgetIsEmpty } from "@storelah/shared/widgets/derive";

/** Most lines a list kind shows here. */
const LINES = 5;

type Line = { key: string; title: string; trailing?: string };

export function WidgetFallback({
  title,
  config,
  data,
  today,
  field,
}: {
  title: string;
  config: WidgetConfig;
  data: WidgetData;
  today: string;
  /** A field of the widget's collection by key. */
  field: (key: string | undefined) => Field | undefined;
}) {
  const name = expandTitle(config.page && config.page.title ? config.page.title : title, today);
  const lines = listLines(config, data, field);
  if (lines) {
    return (
      <Card className="flex flex-col">
        <CardTitle>{name}</CardTitle>
        {lines.length === 0 ? (
          <p className="py-6 text-center text-sm text-ink-3">{emptyText(data)}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {lines.map((l) => (
              <li key={l.key} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                <span className="min-w-0 truncate text-ink">{l.title}</span>
                {l.trailing ? <span className="shrink-0 tabular-nums text-ink-2">{l.trailing}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </Card>
    );
  }
  const { value, caption } = widgetHeadline(config, data, today);
  const money = config.aggregate !== "count" ? field(config.field) : undefined;
  const shown = value === null ? null : money ? shortValue(value, money) : shortNumber(value);
  // Given today, a heatmap counts only the weeks it is titled by, as the phone draws them.
  const empty = widgetIsEmpty(config, data, today);
  return <Stat label={name} value={shown ? <Short {...shown} /> : "–"} sub={empty ? emptyText(data) : caption} />;
}

/** The lines of a list kind (entries, to-dos, best values), or null for a kind that shows a figure. */
function listLines(cfg: WidgetConfig, data: WidgetData, field: (key: string | undefined) => Field | undefined): Line[] | null {
  const fmt = (key: string | undefined, v: unknown) => (v == null || v === "" ? "" : formatValue(v, field(key)));
  switch (data.kind) {
    case "entries":
      return data.rows.slice(0, LINES).map((r) => ({
        key: r.id,
        title: fmt(cfg.titleField, cfg.titleField ? r.data[cfg.titleField] : null) || "Untitled",
        trailing: cfg.trailingField ? fmt(cfg.trailingField, r.data[cfg.trailingField]) : undefined,
      }));
    case "open_items":
    case "item_board":
      return data.items
        .filter((i) => !i.done)
        .slice(0, LINES)
        .map((i) => ({ key: i.id, title: fmt(cfg.titleField, i.title) || "Untitled", trailing: i.due ? formatValue(i.due, { type: "date", options: {} }) : undefined }));
    case "top_values":
      return data.tops.slice(0, LINES).map((t) => ({ key: t.group, title: t.group, trailing: fmt(cfg.field, t.value) }));
    default:
      return null;
  }
}
