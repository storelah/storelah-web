/**
 * Examples of generative ("code") views for the docs page. Each is a TSX file written to the same contract
 * the model gets (src/prompts/PROMPTS-DESIGN-VIEW/WRITE-CODE): only react, motion/react and @kit, theme
 * CSS variables, content in normal flow. The page compiles each with compileView, the checker the model's
 * files go through, and draws it in the same sandbox.
 */
import type { AppColor } from "@/lib/db/schema";
import type { ViewField, ViewResult } from "@/lib/view-frame";

export type GenerativeExample = {
  id: string;
  /** The kind of request that leads to this view. */
  prompt: string;
  note: string;
  color: AppColor | null;
  fields: ViewField[];
  data: (today: string) => Record<string, ViewResult>;
  source: string;
};

const f = (key: string, label: string, type: ViewField["type"], options: ViewField["options"] = {}): ViewField => ({ key, label, type, options });
const MYR = { currency: "MYR" };

/** `today` moved by `n` days, as YYYY-MM-DD. */
function shift(today: string, n: number): string {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const CARD = `background: "var(--bg)", border: "1px solid var(--line)", borderRadius: "var(--radius-lg)", padding: 20`;

export const GENERATIVE_EXAMPLES: GenerativeExample[] = [
  {
    id: "gen-budget-gauge",
    prompt: "Show this month's spending as a fuel gauge against my RM1,500 budget, with my latest expenses beside it.",
    note: "A hand-drawn SVG gauge whose colour turns amber past 70% and red past 90%. Tap an expense for its details.",
    color: "green",
    fields: [f("item", "Item", "text"), f("amount", "Amount", "currency", MYR), f("category", "Category", "select", { choices: [{ value: "food", label: "Food" }, { value: "transport", label: "Transport" }, { value: "bills", label: "Bills" }] }), f("date", "Date", "date")],
    data: (today) => ({
      spent: { kind: "value", value: 1240 },
      budget: { kind: "value", value: 1500 },
      recent: {
        kind: "rows",
        rows: [
          { item: "Nasi lemak", amount: 8.5, category: "food", date: today },
          { item: "Grab to office", amount: 14, category: "transport", date: today },
          { item: "Electricity", amount: 126.4, category: "bills", date: shift(today, -1) },
        ],
      },
    }),
    source: `import { useState } from "react";
import { motion } from "motion/react";
import { Icon, format, value, rows, arc, clamp, ratio, type ViewProps } from "@kit";

export default function View({ data, example }: ViewProps) {
  const spent = value(data, "spent");
  const budget = value(data, "budget") || 1;
  const share = clamp(ratio(spent, budget), 0, 1);
  const recent = rows(data, "recent");
  const [open, setOpen] = useState<number | null>(null);
  const tone = share > 0.9 ? "var(--bad)" : share > 0.7 ? "var(--warn)" : "var(--accent)";
  return (
    <div style={{ ${CARD}, display: "flex", flexWrap: "wrap", gap: 24, alignItems: "center" }}>
      <svg viewBox="0 0 200 120" width="100%" style={{ maxWidth: 260 }}>
        <path d={arc(100, 100, 80, -90, 90)} stroke="var(--surface-2)" strokeWidth={16} fill="none" strokeLinecap="round" />
        <motion.path d={arc(100, 100, 80, -90, -90 + 180 * share)} stroke={tone} strokeWidth={16} fill="none" strokeLinecap="round"
          initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9, ease: "easeOut" }} />
        <text x="100" y="92" textAnchor="middle" style={{ font: "600 26px var(--font)", fill: "var(--ink)", letterSpacing: "-0.02em" }}>{format(budget - spent, "amount")}</text>
        <text x="100" y="112" textAnchor="middle" style={{ font: "12px var(--font)", fill: "var(--ink-3)" }}>left of {format(budget, "amount")}</text>
      </svg>
      <div style={{ flex: "1 1 200px", display: "grid", gap: 8 }}>
        {recent.map((r, i) => (
          <div key={i} onClick={() => setOpen(open === i ? null : i)} style={{ cursor: "pointer", padding: "8px 12px", borderRadius: "var(--radius-md)", background: "var(--surface)" }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
              <Icon name="receipt" size={18} color="var(--ink-2)" />
              <span style={{ flex: 1 }}>{String(r.item)}</span>
              <span style={{ fontVariantNumeric: "tabular-nums" }}>{format(r.amount, "amount")}</span>
            </div>
            {open === i && <div style={{ marginTop: 6, fontSize: 12, color: "var(--ink-3)" }}>{format(r.category, "category")} · {format(r.date, "date")}</div>}
          </div>
        ))}
        {example && <small style={{ color: "var(--ink-3)" }}>Example numbers · tap an expense</small>}
      </div>
    </div>
  );
}
`,
  },
  {
    id: "gen-savings-jars",
    prompt: "Draw each savings goal as a jar filling up. Warn me about any goal due within a month that isn't close.",
    note: "One SVG jar per goal, filled to the share saved. Jars due within 30 days turn amber; finished ones turn green.",
    color: "blue",
    fields: [f("goal", "Goal", "text"), f("saved", "Saved", "currency", MYR), f("target", "Target", "currency", MYR), f("due", "Due", "date")],
    data: (today) => ({
      goals: {
        kind: "rows",
        rows: [
          { goal: "Japan trip", saved: 6800, target: 8000, due: shift(today, 12) },
          { goal: "Emergency fund", saved: 7500, target: 10000, due: shift(today, 48) },
          { goal: "New laptop", saved: 1200, target: 4500, due: shift(today, 93) },
          { goal: "Bike", saved: 900, target: 900, due: shift(today, 20) },
        ],
      },
    }),
    source: `import { motion } from "motion/react";
import { format, rows, ratio, clamp, daysBetween, type ViewProps } from "@kit";

const JAR = "M22 34 Q22 26 30 26 H70 Q78 26 78 34 V110 Q78 122 66 122 H34 Q22 122 22 110 Z";

export default function View({ data, today }: ViewProps) {
  const goals = rows(data, "goals");
  return (
    <div style={{ ${CARD} }}>
      {goals.length === 0 ? (
        <p style={{ margin: 0, color: "var(--ink-3)" }}>No goals yet. Add one and its jar appears here.</p>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 20 }}>
          {goals.map((g, i) => {
            const p = clamp(ratio(Number(g.saved), Number(g.target)), 0, 1);
            const days = daysBetween(today, g.due);
            const urgent = days >= 0 && days <= 30 && p < 0.9;
            const fill = p >= 1 ? "var(--ok)" : urgent ? "var(--warn)" : "var(--accent)";
            const level = 96 * p;
            return (
              <div key={i} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, textAlign: "center" }}>
                <svg viewBox="0 0 100 128" width="100%" style={{ maxWidth: 110 }}>
                  <defs>
                    <clipPath id={"jar-" + i}><path d={JAR} /></clipPath>
                  </defs>
                  <g clipPath={"url(#jar-" + i + ")"}>
                    <rect x="0" y="0" width="100" height="128" style={{ fill: "var(--surface)" }} />
                    <motion.rect x="0" y={122 - level} width="100" height={level} style={{ fill, transformBox: "fill-box", transformOrigin: "bottom" }}
                      initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ duration: 1.1, delay: i * 0.12, ease: [0.23, 1, 0.32, 1] }} />
                  </g>
                  <path d={JAR} fill="none" style={{ stroke: "var(--line-strong)" }} strokeWidth="2" />
                  <rect x="30" y="14" width="40" height="10" rx="3" style={{ fill: "var(--ink-2)" }} />
                  <text x="50" y="84" textAnchor="middle" style={{ font: "600 20px var(--font)", fill: p > 0.45 ? "#ffffff" : "var(--ink)", letterSpacing: "-0.02em" }}>{Math.round(p * 100)}%</text>
                </svg>
                <div style={{ fontWeight: 500 }}>{String(g.goal)}</div>
                <div style={{ fontSize: 12, color: "var(--ink-3)", fontVariantNumeric: "tabular-nums" }}>{format(g.saved, "saved")} of {format(g.target, "target")}</div>
                <div style={{ fontSize: 12, padding: "2px 8px", borderRadius: 999, background: urgent ? "color-mix(in srgb, var(--warn) 14%, transparent)" : "transparent", color: urgent ? "var(--warn)" : "var(--ink-3)" }}>
                  {p >= 1 ? "Done" : days < 0 ? "Past due" : days + " days left"}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
`,
  },
  {
    id: "gen-workout-heatmap",
    prompt: "A calendar heatmap of my workouts over the last 12 weeks, with my current streak.",
    note: "84 days as a grid, darker for longer sessions, with the streak and this month's minutes on top. Tap a day.",
    color: "purple",
    fields: [f("minutes", "Minutes", "number", { unit: "min" }), f("date", "Date", "date")],
    data: (today) => {
      // A believable log: rest days scattered, longer sessions at weekends, an unbroken run at the end.
      const points = Array.from({ length: 84 }, (_, i) => {
        const back = 83 - i;
        const rest = back > 6 && (i * 7) % 5 === 0;
        return { label: shift(today, -back), value: rest ? 0 : 20 + ((i * 37) % 50) };
      });
      return { minutes_by_day: { kind: "series", points } };
    },
    source: `import { useState } from "react";
import { motion } from "motion/react";
import { Icon, format, series, shortDate, type ViewProps } from "@kit";

const WEEKS = 12;
const C = 14;
const G = 3;

export default function View({ data, today }: ViewProps) {
  const byDay = new Map(series(data, "minutes_by_day").map((p) => [p.label, p.value]));
  const end = new Date(today + "T00:00:00Z");
  const days = Array.from({ length: WEEKS * 7 }, (_, i) => {
    const d = new Date(end);
    d.setUTCDate(end.getUTCDate() - (WEEKS * 7 - 1 - i));
    const key = d.toISOString().slice(0, 10);
    return { key, value: byDay.get(key) ?? 0 };
  });
  const max = Math.max(1, ...days.map((d) => d.value));
  let streak = 0;
  for (let i = days.length - 1; i >= 0 && days[i].value > 0; i--) streak++;
  const month = days.filter((d) => d.key.slice(0, 7) === today.slice(0, 7)).reduce((s, d) => s + d.value, 0);
  const active = days.filter((d) => d.value > 0).length;
  const [picked, setPicked] = useState<number | null>(null);
  const shown = picked == null ? null : days[picked];
  return (
    <div style={{ ${CARD}, display: "grid", gap: 18 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 28, alignItems: "flex-end" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Icon name="fire" size={30} color="var(--accent)" />
          <div>
            <div style={{ fontSize: 36, fontWeight: 600, letterSpacing: "-0.03em", lineHeight: 1 }}>{streak}</div>
            <div style={{ fontSize: 12, color: "var(--ink-3)" }}>day streak</div>
          </div>
        </div>
        <div>
          <div style={{ fontSize: 18, fontWeight: 500, fontVariantNumeric: "tabular-nums" }}>{format(month, "minutes")}</div>
          <div style={{ fontSize: 12, color: "var(--ink-3)" }}>this month</div>
        </div>
        <div>
          <div style={{ fontSize: 18, fontWeight: 500 }}>{active} of {days.length}</div>
          <div style={{ fontSize: 12, color: "var(--ink-3)" }}>days trained</div>
        </div>
      </div>
      <svg viewBox={"0 0 " + WEEKS * (C + G) + " " + 7 * (C + G)} width="100%" style={{ maxWidth: 520 }}>
        {days.map((d, i) => (
          <motion.rect key={d.key} x={Math.floor(i / 7) * (C + G)} y={(i % 7) * (C + G)} width={C} height={C} rx={3}
            style={{
              cursor: "pointer",
              fill: d.value ? "color-mix(in srgb, var(--accent) " + Math.round(25 + (75 * d.value) / max) + "%, var(--surface))" : "var(--surface-2)",
              stroke: picked === i ? "var(--ink)" : "none",
              strokeWidth: 1.5,
            }}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: i * 0.006 }}
            onClick={() => setPicked(picked === i ? null : i)} />
        ))}
      </svg>
      <div style={{ fontSize: 12, color: "var(--ink-3)" }}>
        {shown ? shortDate(shown.key) + " · " + (shown.value ? format(shown.value, "minutes") : "rest day") : "Last 12 weeks · tap a day"}
      </div>
    </div>
  );
}
`,
  },
  {
    id: "gen-invoice-timeline",
    prompt: "A timeline of this month's invoices by due date: paid, waiting, and overdue ones that pulse. Put what I'm still owed on top.",
    note: "Invoices placed on the month by due date, overdue ones pulsing red, with the amount still owed as the headline.",
    color: null,
    fields: [f("client", "Client", "text"), f("amount", "Amount", "currency", MYR), f("due", "Due", "date"), f("status", "Status", "select", { choices: [{ value: "paid", label: "Paid" }, { value: "sent", label: "Sent" }, { value: "overdue", label: "Overdue" }] })],
    data: (today) => {
      const first = `${today.slice(0, 8)}01`;
      return {
        owed: { kind: "value", value: 7350 },
        invoices: {
          kind: "rows",
          rows: [
            { client: "Kopi & Co", amount: 1800, due: shift(first, 3), status: "paid" },
            { client: "Studio Lima", amount: 2450, due: shift(first, 9), status: "overdue" },
            { client: "Harbour Labs", amount: 3200, due: shift(first, 17), status: "sent" },
            { client: "Nadia (logo)", amount: 600, due: shift(first, 22), status: "paid" },
            { client: "Petal Florist", amount: 1700, due: shift(first, 27), status: "sent" },
          ],
        },
      };
    },
    source: `import { motion } from "motion/react";
import { format, rows, value, shortDate, daysBetween, type ViewProps } from "@kit";

const TONE: Record<string, string> = { paid: "var(--ok)", sent: "var(--ink-2)", overdue: "var(--bad)" };

export default function View({ data, today }: ViewProps) {
  const list = rows(data, "invoices").slice().sort((a, b) => String(a.due).localeCompare(String(b.due)));
  const owed = value(data, "owed");
  const overdue = list.filter((r) => r.status === "overdue").length;
  const first = today.slice(0, 8) + "01";
  const pos = (d: unknown) => Math.min(96, Math.max(4, (daysBetween(first, d) / 30) * 92 + 4));
  return (
    <div style={{ ${CARD}, display: "grid", gap: 18 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 12 }}>
        <div>
          <div style={{ fontSize: 12, color: "var(--ink-3)" }}>Still owed to you</div>
          <div style={{ fontSize: 34, fontWeight: 600, letterSpacing: "-0.03em", fontVariantNumeric: "tabular-nums" }}>{format(owed, "amount")}</div>
        </div>
        {overdue > 0 && (
          <div style={{ fontSize: 12, fontWeight: 500, color: "var(--bad)", background: "color-mix(in srgb, var(--bad) 12%, transparent)", padding: "4px 10px", borderRadius: 999 }}>
            {overdue} overdue
          </div>
        )}
      </div>
      <div style={{ position: "relative", height: 64 }}>
        <div style={{ position: "absolute", left: 0, right: 0, top: 31, height: 2, background: "var(--line)" }} />
        <div style={{ position: "absolute", left: pos(today) + "%", top: 0, bottom: 8, width: 1, background: "var(--ink-3)" }} />
        <div style={{ position: "absolute", left: pos(today) + "%", top: 46, transform: "translateX(-50%)", fontSize: 11, color: "var(--ink-3)" }}>Today</div>
        {list.map((r, i) => (
          <div key={i} title={String(r.client)} style={{ position: "absolute", left: pos(r.due) + "%", top: 24, width: 16, height: 16, transform: "translateX(-50%)" }}>
            {r.status === "overdue" && (
              <motion.span style={{ position: "absolute", inset: 0, borderRadius: 999, background: "var(--bad)" }}
                animate={{ scale: [1, 2.4], opacity: [0.45, 0] }} transition={{ duration: 1.6, repeat: Infinity, ease: "easeOut" }} />
            )}
            <span style={{ position: "relative", display: "block", width: 16, height: 16, borderRadius: 999, background: r.status === "paid" ? TONE.paid : "var(--bg)", border: "3px solid " + (TONE[String(r.status)] ?? "var(--ink-2)") }} />
          </div>
        ))}
      </div>
      <div style={{ display: "grid", gap: 2 }}>
        {list.map((r, i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 0", borderTop: i ? "1px solid var(--line)" : "none" }}>
            <span style={{ width: 8, height: 8, borderRadius: 999, background: TONE[String(r.status)] ?? "var(--ink-2)", flex: "none" }} />
            <span style={{ flex: 1 }}>{String(r.client)}</span>
            <span style={{ fontSize: 12, color: "var(--ink-3)", width: 52 }}>{shortDate(r.due)}</span>
            <span style={{ fontVariantNumeric: "tabular-nums", textDecoration: r.status === "paid" ? "line-through" : "none", color: r.status === "paid" ? "var(--ink-3)" : "var(--ink)" }}>{format(r.amount, "amount")}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
`,
  },
  {
    id: "gen-dose-clock",
    prompt: "Show today's medicine doses on a 24-hour clock so I can see what's taken and what's next.",
    note: "A 24-hour dial with each dose as a marker, filled once taken, and a hand at the current time.",
    color: "red",
    fields: [f("medicine", "Medicine", "text"), f("time", "Time", "text"), f("taken", "Taken", "boolean")],
    data: () => ({
      doses: {
        kind: "rows",
        rows: [
          { medicine: "Metformin 500mg", time: "08:00", taken: true },
          { medicine: "Vitamin D", time: "08:00", taken: true },
          { medicine: "Metformin 500mg", time: "14:00", taken: false },
          { medicine: "Amlodipine 5mg", time: "21:00", taken: false },
        ],
      },
    }),
    source: `import { motion } from "motion/react";
import { Icon, rows, arc, type ViewProps } from "@kit";

const hourOf = (t: unknown) => {
  const [h, m] = String(t).split(":").map(Number);
  return (h || 0) + (m || 0) / 60;
};
const at = (h: number, r: number) => {
  const a = (h / 24) * 2 * Math.PI - Math.PI / 2;
  return [100 + r * Math.cos(a), 100 + r * Math.sin(a)];
};

export default function View({ data }: ViewProps) {
  const doses = rows(data, "doses");
  const now = new Date();
  const nowH = now.getHours() + now.getMinutes() / 60;
  const taken = doses.filter((d) => d.taken === true).length;
  const [hx, hy] = at(nowH, 58);
  return (
    <div style={{ ${CARD}, display: "flex", flexWrap: "wrap", gap: 24, alignItems: "center" }}>
      <svg viewBox="0 0 200 200" width="100%" style={{ maxWidth: 220 }}>
        <circle cx="100" cy="100" r="80" fill="none" style={{ stroke: "var(--surface-2)" }} strokeWidth="14" />
        <motion.path d={arc(100, 100, 80, 0, (nowH / 24) * 360)} fill="none" strokeWidth="14" strokeLinecap="round"
          style={{ stroke: "color-mix(in srgb, var(--accent) 22%, transparent)" }}
          initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1 }} />
        {[0, 6, 12, 18].map((h) => {
          const [x, y] = at(h, 96);
          return <text key={h} x={x} y={y + 4} textAnchor="middle" style={{ font: "10px var(--font)", fill: "var(--ink-3)" }}>{h === 0 ? "24" : h}</text>;
        })}
        {doses.map((d, i) => {
          const [x, y] = at(hourOf(d.time), 80);
          return (
            <motion.circle key={i} cx={x} cy={y} r={8} strokeWidth={3}
              style={{ fill: d.taken ? "var(--accent)" : "var(--bg)", stroke: "var(--accent)" }}
              initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.3 + i * 0.1, type: "spring" }} />
          );
        })}
        <line x1="100" y1="100" x2={hx} y2={hy} strokeWidth="2.5" strokeLinecap="round" style={{ stroke: "var(--ink)" }} />
        <circle cx="100" cy="100" r="4" style={{ fill: "var(--ink)" }} />
        <text x="100" y="134" textAnchor="middle" style={{ font: "600 15px var(--font)", fill: "var(--ink)" }}>{taken} of {doses.length}</text>
        <text x="100" y="148" textAnchor="middle" style={{ font: "10px var(--font)", fill: "var(--ink-3)" }}>taken today</text>
      </svg>
      <div style={{ flex: "1 1 220px", display: "grid", gap: 8 }}>
        {doses.map((d, i) => {
          const missed = !d.taken && hourOf(d.time) < nowH;
          return (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", borderRadius: "var(--radius-md)", background: "var(--surface)" }}>
              <span style={{ fontFamily: "var(--font-mono)", fontSize: 13, color: "var(--ink-2)" }}>{String(d.time)}</span>
              <span style={{ flex: 1 }}>{String(d.medicine)}</span>
              {d.taken ? <Icon name="check" size={18} color="var(--ok)" /> : missed ? <span style={{ fontSize: 12, color: "var(--bad)" }}>Missed</span> : <span style={{ fontSize: 12, color: "var(--ink-3)" }}>Due</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
`,
  },
  {
    id: "gen-receipt",
    prompt: "Print this month's spending like a shop receipt, with the total and what's left of my budget at the bottom.",
    note: "A receipt with dotted leaders, a total, the budget left, a barcode and a torn edge, all in CSS and SVG.",
    color: "yellow",
    fields: [f("item", "Item", "text"), f("amount", "Amount", "currency", MYR)],
    data: () => ({
      total: { kind: "value", value: 812.6 },
      budget: { kind: "value", value: 1200 },
      items: {
        kind: "rows",
        rows: [
          { item: "Groceries", amount: 312.4 },
          { item: "Petrol", amount: 180 },
          { item: "Electricity", amount: 126.4 },
          { item: "Eating out", amount: 98.8 },
          { item: "Phone bill", amount: 58 },
          { item: "Cinema", amount: 37 },
        ],
      },
    }),
    source: `import { motion } from "motion/react";
import { format, rows, value, type ViewProps } from "@kit";

const Line = ({ left, right, strong }: { left: string; right: string; strong?: boolean }) => (
  <div style={{ display: "flex", alignItems: "baseline", gap: 6, fontWeight: strong ? 700 : 400, fontSize: strong ? 15 : 13 }}>
    <span>{left}</span>
    <span style={{ flex: 1, borderBottom: "1px dotted var(--line-strong)", transform: "translateY(-3px)" }} />
    <span style={{ fontVariantNumeric: "tabular-nums" }}>{right}</span>
  </div>
);

export default function View({ data, today }: ViewProps) {
  const items = rows(data, "items");
  const total = value(data, "total");
  const budget = value(data, "budget");
  const left = budget - total;
  const month = new Date(today + "T00:00:00Z").toLocaleString("en-MY", { month: "long", year: "numeric", timeZone: "UTC" });
  const bars = Array.from({ length: 38 }, (_, i) => 1 + ((Math.round(total * 100) >> (i % 13)) % 3));
  let x = 0;
  return (
    <div style={{ background: "var(--surface)", borderRadius: "var(--radius-lg)", padding: "24px 16px" }}>
      <motion.div initial={{ y: -16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.6, ease: "easeOut" }}
        style={{ maxWidth: 340, margin: "0 auto", filter: "drop-shadow(0 6px 14px rgb(0 0 0 / 0.08))" }}>
        <div style={{ background: "var(--bg)", padding: "22px 22px 10px", fontFamily: "var(--font-mono)", color: "var(--ink)", display: "grid", gap: 8 }}>
          <div style={{ textAlign: "center", fontWeight: 700, letterSpacing: "0.12em" }}>MONTHLY SPEND</div>
          <div style={{ textAlign: "center", fontSize: 12, color: "var(--ink-3)" }}>{month.toUpperCase()}</div>
          <div style={{ borderTop: "1px dashed var(--line-strong)", margin: "6px 0" }} />
          {items.length === 0 && <div style={{ textAlign: "center", fontSize: 13, color: "var(--ink-3)" }}>NOTHING SPENT YET</div>}
          {items.map((r, i) => <Line key={i} left={String(r.item).toUpperCase()} right={format(r.amount, "amount")} />)}
          <div style={{ borderTop: "1px dashed var(--line-strong)", margin: "6px 0" }} />
          <Line left="TOTAL" right={format(total, "amount")} strong />
          <Line left="BUDGET" right={format(budget, "amount")} />
          <div style={{ color: left < 0 ? "var(--bad)" : "var(--accent)" }}>
            <Line left={left < 0 ? "OVER BY" : "LEFT"} right={format(Math.abs(left), "amount")} strong />
          </div>
          <svg viewBox="0 0 100 18" width="100%" style={{ marginTop: 10 }} preserveAspectRatio="none">
            {bars.map((w, i) => {
              const bar = <rect key={i} x={x} y="0" width={w * 0.8} height="18" style={{ fill: "var(--ink)" }} />;
              x += w * 0.8 + 0.9;
              return bar;
            })}
          </svg>
          <div style={{ textAlign: "center", fontSize: 11, color: "var(--ink-3)", letterSpacing: "0.1em" }}>THANK YOU · KEEP TRACKING</div>
        </div>
        <svg viewBox="0 0 100 4" width="100%" preserveAspectRatio="none" style={{ display: "block" }}>
          <path d={"M0 0 " + Array.from({ length: 25 }, (_, i) => "L" + (i * 4 + 2) + " 4 L" + (i * 4 + 4) + " 0").join(" ") + " Z"} style={{ fill: "var(--bg)" }} />
        </svg>
      </motion.div>
    </div>
  );
}
`,
  },
];
