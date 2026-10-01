import type { RecordRow } from "@/lib/db/schema";
import type { CollectionWithFields } from "@/lib/apps";
import type { CalendarConfig } from "@/lib/registry/components";
import { Card, CardTitle, cx } from "@/components/ui";
import { formatValue } from "@/lib/aggregate";

const TZ = "Asia/Kuala_Lumpur";

export function CalendarComponent({
  title,
  config,
  collection,
  records,
}: {
  title: string;
  config: CalendarConfig;
  collection: CollectionWithFields;
  records: RecordRow[];
}) {
  const titleField = collection.fields.find((f) => f.key === config.titleField);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
  const [y, m] = today.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const leading = (first.getUTCDay() + 6) % 7;
  const byDay = new Map<string, RecordRow[]>();
  for (const r of records) {
    const raw = r.data[config.dateField];
    if (!raw) continue;
    const d = new Date(String(raw));
    if (Number.isNaN(d.getTime())) continue;
    const key = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);
    byDay.set(key, [...(byDay.get(key) ?? []), r]);
  }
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
          const items = byDay.get(key) ?? [];
          return (
            <div key={key} className={cx("min-h-14 rounded-[10px] p-1.5", key === today ? "ring-2 ring-ink" : "", items.length ? "bg-surface" : "bg-bg")}>
              <div className={cx("text-[11px]", key === today ? "font-semibold text-ink" : "text-ink-3")}>{day}</div>
              {items.slice(0, 2).map((r) => (
                <div key={r.id} className="mt-0.5 truncate rounded-[6px] bg-ink px-1 text-[10px] text-bg">
                  {formatValue(r.data[config.titleField], titleField) || "entry"}
                </div>
              ))}
              {items.length > 2 && <div className="text-[10px] text-ink-3">+{items.length - 2}</div>}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
