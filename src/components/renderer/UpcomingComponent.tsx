import type { Field } from "@/lib/db/schema";
import { formatValue, shortValue } from "@/lib/format";
import { CardTitle, Chip, cx, Empty } from "@/components/ui";
import { ColorCard } from "./color-card";
import { Short } from "@/components/ui/Short";
import { upcomingDayText as dayText, upcomingRelative as relative, type UpcomingItem } from "@storelah/shared/render/upcoming";

export type { UpcomingItem } from "@storelah/shared/render/upcoming";

/**
 * What is due next and what is late: entries soonest first (upcomingRows), overdue ones on a red tint with how late
 * they are. Each row: the title, then the subtitle (an amount, shortened from 1,000 up), the status and the date.
 */
export function UpcomingComponent({
  title,
  today,
  rows,
  titleField,
  subtitleField,
  statusField,
  allDone,
  fill,
}: {
  title: string;
  /** YYYY-MM-DD in the app time zone. */
  today: string;
  rows: UpcomingItem[];
  titleField?: Field;
  subtitleField?: Field;
  statusField?: Field;
  /** Finished entries are hidden (a doneValue is set): the empty state then says so. */
  allDone?: boolean;
  /** A colour card's fill (`card: "color"`, cardFill); absent for a plain card. */
  fill?: string;
}) {
  const overdue = rows.filter((r) => relative(today, r).tone === "bad").length;
  const hint = overdue ? <span className="font-medium text-bad">{overdue} overdue</span> : rows.length ? `Next ${rows.length}` : undefined;

  return (
    <ColorCard fill={fill}>
      <CardTitle hint={hint}>{title}</CardTitle>
      {rows.length === 0 ? (
        <Empty>{allDone ? "All caught up. Nothing due." : "Nothing coming up."}</Empty>
      ) : (
        <ul className={cx("-mx-2", fill ? "space-y-1.5" : "space-y-0.5")}>
          {rows.map((row) => {
            const rel = relative(today, row);
            const sub = row.subtitle != null && row.subtitle !== "" ? shortValue(row.subtitle, subtitleField) : null;
            const status = row.status && statusField ? formatValue(row.status, statusField) : null;
            const when = `${dayText(row.date)}${row.time ? `, ${row.time}` : ""}`;
            return (
              <li
                key={row.id}
                // On colour, each row is a translucent white surface (overdue ones a stronger, red-tinted one).
                className={cx("flex items-center gap-3 rounded-[var(--radius-sm)] px-2 py-2.5", fill ? (rel.tone === "bad" ? "bg-bad/20" : "bg-surface") : rel.tone === "bad" && "bg-bad/5")}
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-ink">{formatValue(row.title, titleField) || "Untitled"}</p>
                  <p className="mt-0.5 truncate text-xs text-ink-3">
                    {sub && (
                      <>
                        <span className="text-ink-2">
                          <Short {...sub} />
                        </span>
                        {" · "}
                      </>
                    )}
                    {status && `${status} · `}
                    {when}
                  </p>
                </div>
                <Chip tone={rel.tone} className="shrink-0">
                  {rel.label}
                </Chip>
              </li>
            );
          })}
        </ul>
      )}
    </ColorCard>
  );
}
