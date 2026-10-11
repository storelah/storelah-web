import type { Field } from "@/lib/db/schema";
import { formatDateTime, formatValue, shortNumber, shortValue } from "@/lib/format";
import type { RowGroup } from "@/lib/records";
import { CardTitle, cx, Empty } from "@/components/ui";
import { ColorCard } from "./color-card";
import { Short } from "@/components/ui/Short";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A date field's value as "14 Oct", a datetime's as "14 Oct, 9:30 am". */
function shortDate(value: unknown, field: Field): string {
  if (value == null || value === "") return "";
  const s = String(value);
  if (field.type === "datetime") return formatDateTime(s, false);
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}` : s;
}

/**
 * A read-only status board: one column per choice of the group field, in choice order (empty ones too), each with
 * its count, an optional total (sumField) and its first cards (groupedRows). Columns snap sideways on a phone.
 */
export function KanbanComponent({
  title,
  groups,
  sums,
  titleField,
  subtitleField,
  amountField,
  dateField,
  sumField,
  fill,
}: {
  title: string;
  groups: RowGroup[];
  /** Total of sumField per group, by the group's stored value ("(none)" for entries without one). */
  sums?: Record<string, number>;
  titleField?: Field;
  subtitleField?: Field;
  amountField?: Field;
  dateField?: Field;
  sumField?: Field;
  /** A colour card's fill (`card: "color"`, cardFill); absent for a plain card. */
  fill?: string;
}) {
  // A card in a column: white on the grey column, a stronger translucent white on a colour card's tinted column.
  const raised = fill ? "bg-white/[0.16]" : "bg-bg";
  const total = groups.reduce((n, g) => n + g.count, 0);
  return (
    <ColorCard fill={fill}>
      <CardTitle hint={`${total} ${total === 1 ? "entry" : "entries"}`}>{title}</CardTitle>
      {groups.length === 0 && <Empty>Nothing here yet.</Empty>}
      <div className="scrollbar-none -mx-6 flex snap-x snap-mandatory scroll-px-6 gap-3 overflow-x-auto px-6 pb-1">
        {groups.map((g) => {
          const sum = sums && sumField ? (sums[g.value ?? "(none)"] ?? 0) : null;
          const more = g.count - g.rows.length;
          return (
            <section key={g.value ?? "(none)"} className="flex w-[78%] max-w-72 shrink-0 snap-start flex-col rounded-[var(--radius-md)] bg-surface p-2 sm:w-64">
              <header className="flex items-center gap-2 px-1.5 pt-1 pb-2">
                <h4 className="min-w-0 truncate text-sm font-medium text-ink">{g.label}</h4>
                <span className={cx("rounded-[var(--radius-pill)] px-2 py-0.5 text-xs text-ink-2 tabular-nums", raised)}>{g.count}</span>
                {sum != null && (
                  <span className="ml-auto shrink-0 text-xs text-ink-3 tabular-nums">
                    <Short {...shortValue(sum, sumField)} />
                  </span>
                )}
              </header>
              <ul className="space-y-1.5">
                {g.rows.map((r) => {
                  const sub = subtitleField ? formatValue(r.data[subtitleField.key], subtitleField) : "";
                  const amount = amountField ? r.data[amountField.key] : undefined;
                  const date = dateField ? shortDate(r.data[dateField.key], dateField) : "";
                  return (
                    <li key={r.id} className={cx("rounded-[var(--radius-sm)] px-3 py-2.5", raised)}>
                      <p className="line-clamp-2 text-sm text-ink">{formatValue(r.data[titleField?.key ?? ""], titleField) || "Untitled"}</p>
                      {(sub || date || (amount != null && amount !== "")) && (
                        <div className="mt-1 flex items-center gap-2 text-xs text-ink-3">
                          <span className="min-w-0 truncate">{[sub, date].filter(Boolean).join(" · ")}</span>
                          {amount != null && amount !== "" && (
                            <span className="ml-auto shrink-0 font-medium text-ink-2 tabular-nums">
                              <Short {...shortValue(amount, amountField)} />
                            </span>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              {g.rows.length === 0 && <p className="rounded-[var(--radius-sm)] border border-dashed border-line px-3 py-4 text-center text-xs text-ink-3">Nothing here</p>}
              {more > 0 && <p className="px-1.5 pt-2 text-xs text-ink-3">+{shortNumber(more).short} more</p>}
            </section>
          );
        })}
      </div>
    </ColorCard>
  );
}
