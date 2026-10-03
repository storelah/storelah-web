import type { CSSProperties } from "react";
import type { Field } from "@/lib/db/schema";
import { formatValue, shortNumber, shortValue } from "@/lib/format";
import type { CalendarDay } from "@/lib/records";
import type { CalendarConfig } from "@/lib/registry/components";
import { HEAT_SHADES } from "@/lib/registry/vocab";
import { Card, CardTitle, cx } from "@/components/ui";

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];

/** How much of the data colour each heat shade mixes into the surface, lightest first. Five levels with the empty one. */
const SHADE_MIX = [22, 45, 70, 100] as const;

/**
 * The current month, in one of two styles (config.style):
 *  - agenda (default): each day lists its two newest entries and how many more there are;
 *  - heatmap: each day is shaded by its value (entries, or the day's total of a numeric field), with a legend.
 * `days` is already grouped by day in SQL (calendarMonth).
 */
export function CalendarComponent({
  title,
  today,
  days,
  titleField,
  config,
  heatField,
}: {
  title: string;
  today: string;
  days: CalendarDay[];
  titleField?: Field;
  config?: Pick<CalendarConfig, "style" | "heat">;
  /** The field a heatmap sums, to format its values (money, units). */
  heatField?: Field;
}) {
  const [y, m] = today.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const leading = (first.getUTCDay() + 6) % 7;
  const byDay = new Map(days.map((d) => [d.day, d]));
  const cells = [...Array(leading).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  const keyOf = (day: number) => `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const month = first.toLocaleString("en-MY", { month: "long", year: "numeric", timeZone: "UTC" });

  if (config?.style === "heatmap") {
    const sum = config.heat?.aggregate === "sum";
    // The legend is shortened (RM 1.2K+); a day's own label keeps the exact figure.
    const round = (v: number) => Math.round(v * 100) / 100;
    const fmt = (v: number) => (sum && heatField ? shortValue(round(v), heatField).full : String(round(v)));
    const fmtShort = (v: number) => (sum && heatField ? shortValue(round(v), heatField).short : shortNumber(round(v)).short);
    const steps = thresholds(config.heat?.thresholds, Math.max(0, ...days.map((d) => d.value)), !sum);
    return (
      <Card>
        <CardTitle hint={month}>{title}</CardTitle>
        <div className="grid grid-cols-7 gap-1.5 text-xs">
          {WEEKDAYS.map((d, i) => (
            <div key={i} className="py-1 text-center text-ink-3">
              {d}
            </div>
          ))}
          {cells.map((day, i) => {
            if (day === null) return <div key={`e${i}`} />;
            const key = keyOf(day);
            const entry = byDay.get(key);
            const level = entry ? levelOf(entry.value, steps) : 0;
            const label = entry ? `${day} ${month}: ${sum ? fmt(entry.value) : `${entry.count} ${entry.count === 1 ? "entry" : "entries"}`}` : `${day} ${month}: nothing`;
            return (
              <div
                key={key}
                title={label}
                aria-label={label}
                className={cx("flex aspect-square min-h-9 items-start rounded-[10px] p-1", level === 0 && "bg-surface")}
                style={level ? shadeStyle(level, steps.length) : undefined}
              >
                {key === today ? (
                  // On the darker shades a blue circle would vanish, so today is drawn in white there.
                  <Today day={day} inverse={level > 0 && shadeMix(level, steps.length) >= 70} />
                ) : (
                  <span className={cx("px-1 py-0.5 text-[11px]", level === 0 && "text-ink-3")}>{day}</span>
                )}
              </div>
            );
          })}
        </div>
        <Legend steps={steps} fmt={fmtShort} />
      </Card>
    );
  }

  return (
    <Card>
      <CardTitle hint={month}>{title}</CardTitle>
      <div className="grid grid-cols-7 gap-1 text-xs">
        {WEEKDAYS.map((d, i) => (
          <div key={i} className="py-1 text-center text-ink-3">
            {d}
          </div>
        ))}
        {cells.map((day, i) => {
          if (day === null) return <div key={`e${i}`} />;
          const key = keyOf(day);
          const entry = byDay.get(key);
          return (
            <div key={key} className={cx("min-h-14 rounded-[10px] p-1.5", entry ? "bg-surface" : "bg-bg")}>
              {key === today ? <Today day={day} /> : <div className="text-[11px] text-ink-3">{day}</div>}
              {(entry?.titles ?? []).map((t, n) => (
                <div key={n} className="mt-0.5 truncate rounded-[6px] bg-data px-1 text-[10px] text-data-ink">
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

/**
 * The lowest value of each shade, ascending, at most HEAT_SHADES. Given ones are used as they are; otherwise the
 * month's highest day is split into quarters (whole numbers for counts, so one entry always shows).
 */
function thresholds(given: number[] | undefined, max: number, whole: boolean): number[] {
  if (given?.length) return given.slice(0, HEAT_SHADES);
  if (max <= 0) return [whole ? 1 : 0.01];
  const raw = Array.from({ length: HEAT_SHADES }, (_, k) => (k === 0 ? (whole ? 1 : 0.01) : (max * k) / HEAT_SHADES));
  const steps = raw.map((t) => (whole ? Math.max(1, Math.ceil(t)) : Math.round(t * 100) / 100));
  return steps.filter((t, i) => i === 0 || t > steps[i - 1]);
}

/** 0 when below the first threshold, else how many thresholds the value reaches. */
function levelOf(value: number, steps: number[]): number {
  return steps.filter((t) => value >= t).length;
}

/** Fewer thresholds than shades spread over the scale, so the darkest level is always the full data colour. */
function shadeMix(level: number, count: number): number {
  return SHADE_MIX[Math.round((level * SHADE_MIX.length) / count) - 1];
}

function shadeStyle(level: number, count: number): CSSProperties {
  const mix = shadeMix(level, count);
  return {
    background: `color-mix(in srgb, var(--color-data) ${mix}%, var(--color-surface))`,
    color: mix >= 70 ? "var(--color-data-ink)" : "var(--color-ink-2)",
  };
}

/** Today's date in a filled circle: the data colour with white text, or white with coloured text on a dark heat shade. */
function Today({ day, inverse }: { day: number; inverse?: boolean }) {
  return (
    <span
      aria-current="date"
      className={cx(
        "inline-flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums",
        inverse ? "bg-bg text-data" : "bg-data text-data-ink",
      )}
    >
      {day}
    </span>
  );
}

function Legend({ steps, fmt }: { steps: number[]; fmt: (v: number) => string }) {
  return (
    <div className="mt-4 flex flex-wrap items-end justify-end gap-x-1.5 gap-y-2 text-[11px] text-ink-3">
      <span className="pb-0.5 pr-1">Less</span>
      <Swatch label="0" />
      {steps.map((t, i) => (
        <Swatch key={i} label={`${fmt(t)}+`} style={shadeStyle(i + 1, steps.length)} />
      ))}
      <span className="pb-0.5 pl-1">More</span>
    </div>
  );
}

function Swatch({ label, style }: { label: string; style?: CSSProperties }) {
  return (
    <span className="flex flex-col items-center gap-1">
      <span className={cx("h-3.5 w-3.5 rounded-[4px]", !style && "bg-surface ring-1 ring-line")} style={style} />
      <span className="tabular-nums">{label}</span>
    </span>
  );
}
