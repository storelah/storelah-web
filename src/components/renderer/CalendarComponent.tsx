import type { Field } from "@/lib/db/schema";
import { formatValue } from "@/lib/format";
import type { CalendarDay } from "@/lib/records";
import { Card, CardTitle, cx } from "@/components/ui";

/** The current month. `days` is already grouped by day in SQL: a count and the two newest titles per day. */
export function CalendarComponent({ title, today, days, titleField }: { title: string; today: string; days: CalendarDay[]; titleField?: Field }) {
  const [y, m] = today.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const leading = (first.getUTCDay() + 6) % 7;
  const byDay = new Map(days.map((d) => [d.day, d]));
  const cells = [...Array(leading).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  return (
    <Card>
      <CardTitle hint={first.toLocaleString("en-MY", { month: "long", year: "numeric", timeZone: "UTC" })}>{title}</CardTitle>
      <div className="grid grid-cols-7 gap-1 text-xs">
        {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
          <div key={i} className="py-1 text-center text-ink-3">
            {d}
          </div>
        ))}
        {cells.map((day, i) => {
          if (day === null) return <div key={`e${i}`} />;
          const key = `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
          const entry = byDay.get(key);
          return (
            <div key={key} className={cx("min-h-14 rounded-[10px] p-1.5", key === today ? "ring-2 ring-ink" : "", entry ? "bg-surface" : "bg-bg")}>
              <div className={cx("text-[11px]", key === today ? "font-semibold text-ink" : "text-ink-3")}>{day}</div>
              {(entry?.titles ?? []).map((t, n) => (
                <div key={n} className="mt-0.5 truncate rounded-[6px] bg-accent px-1 text-[10px] text-accent-ink">
                  {formatValue(t, titleField) || "entry"}
                </div>
              ))}
              {entry && entry.count > entry.titles.length && <div className="text-[10px] text-ink-3">+{entry.count - entry.titles.length}</div>}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
