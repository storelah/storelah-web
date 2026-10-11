import type { Field } from "@/lib/db/schema";
import { formatValue, shortValue } from "@/lib/format";
import type { UpcomingRow } from "@/lib/records";
import { CardTitle, Chip, cx, Empty } from "@/components/ui";
import { ColorCard } from "./color-card";
import { Short } from "@/components/ui/Short";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** An upcoming entry with its optional second line (the subtitle field's raw value). */
export type UpcomingItem = UpcomingRow & { subtitle?: unknown };

const utc = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};

/** Whole days from `today` to `day` (negative in the past). Both YYYY-MM-DD; calendar arithmetic only. */
function daysBetween(today: string, day: string): number {
  return Math.round((utc(day).getTime() - utc(today).getTime()) / 86_400_000);
}

/** "Fri 16 Oct", built from the date's own numbers (never Intl text, so server and browser agree). */
function dayText(day: string): string {
  const d = utc(day);
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** How far away an entry is: "3d overdue", "Today", "Tomorrow", a weekday within the week, "in 12d" after it. */
function relative(today: string, row: UpcomingItem): { label: string; tone: "bad" | "warn" | "neutral" } {
  const n = daysBetween(today, row.date);
  if (n < 0 || row.overdue) return { label: `${Math.max(1, -n)}d overdue`, tone: "bad" };
  if (n === 0) return { label: "Today", tone: "warn" };
  if (n === 1) return { label: "Tomorrow", tone: "neutral" };
  if (n < 7) return { label: WEEKDAYS[utc(row.date).getUTCDay()], tone: "neutral" };
  return { label: `in ${n}d`, tone: "neutral" };
}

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
