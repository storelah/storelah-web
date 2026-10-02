import type { Metadata } from "next";
import type { ReactNode } from "react";
import { CalendarComponent } from "@/components/renderer/CalendarComponent";
import { ChartComponent } from "@/components/renderer/ChartComponent";
import { CodeView } from "@/components/renderer/CodeView";
import { CustomComponent } from "@/components/renderer/CustomComponent";
import { FormComponent } from "@/components/renderer/FormComponent";
import { SummaryCard } from "@/components/renderer/SummaryCard";
import { TableComponent } from "@/components/renderer/TableComponent";
import { Eyebrow, PageTitle } from "@/components/ui";
import { localToday } from "@/lib/format";
import { compileView } from "@/lib/registry/code";
import { APP_THEMES } from "@/lib/themes";
import { viewTheme } from "@/lib/view-frame";
import { DOC_SECTIONS } from "./catalog";
import { DocsNav } from "./DocsNav";
import { GENERATIVE_EXAMPLES } from "./generative-examples";
import { BLOCK_VIEWS, BLOCK_VOCABULARY, BY_CATEGORY, BY_WEEK, calendarDays, EXPENSES, TABLE_ROWS, VIEW_DATA } from "./samples";

export const metadata: Metadata = { title: "Components · storelah" };

const amount = EXPENSES.fields.find((f) => f.key === "amount");
const greenChart = APP_THEMES.green.chart;
const entries = new Map(DOC_SECTIONS.flatMap((s) => s.children.map((c) => [c.value, c.label] as const)));

/** One component: anchored by the catalog id, with what it is, where it comes from and a live demo. */
function Entry({ id, meta, note, children }: { id: string; meta: string; note: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 space-y-4 border-t border-line pt-8">
      <div className="space-y-1">
        <h3 className="text-xl font-normal tracking-tight text-ink">{entries.get(id)}</h3>
        <div className="text-sm text-ink-2">{note}</div>
        <p className="font-mono text-xs text-ink-3">{meta}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

/** A demo that would write to the database: drawn for real, but inert. */
function Inert({ children }: { children: ReactNode }) {
  return (
    <div inert className="select-none">
      {children}
    </div>
  );
}

function Group({ index, children }: { index: number; children: ReactNode }) {
  const s = DOC_SECTIONS[index];
  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <Eyebrow>{String(index + 1).padStart(2, "0")}</Eyebrow>
        <h2 className="text-2xl font-normal tracking-tight text-ink">{s.label}</h2>
        <p className="max-w-2xl text-sm text-ink-2">{s.blurb}</p>
      </div>
      {children}
    </div>
  );
}

export default function DocsPage() {
  const today = localToday();
  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-[220px_minmax(0,1fr)]">
      <aside className="lg:sticky lg:top-24 lg:max-h-[calc(100vh-7rem)] lg:self-start lg:overflow-y-auto">
        <DocsNav />
      </aside>

      <div className="min-w-0 space-y-16">
        <PageTitle sub="Everything the app builder can put on an app, drawn live. The menu follows where you are on the page.">What the builder makes</PageTitle>

        <Group index={0}>
          <Entry id="form" meta="form@1 · FormComponent.tsx · placed by the app builder" note="Inputs for a table's fields; saves one entry. One per table. Inert here, so nothing is saved.">
            <Inert>
              <FormComponent title="Add an expense" config={{ collection: "expenses" }} collection={EXPENSES} />
            </Inert>
          </Entry>

          <Entry id="table" meta="table@1 · TableComponent.tsx · placed by the app builder" note="A table's entries, a page at a time, with chosen columns and sort. Inert here.">
            <Inert>
              <TableComponent
                componentId="demo-table"
                title="Expenses"
                config={{ collection: "expenses", columns: ["item", "amount", "category", "date"] }}
                collection={EXPENSES}
                initial={{ rows: TABLE_ROWS, nextCursor: null }}
                total={TABLE_ROWS.length}
              />
            </Inert>
          </Entry>

          <Entry id="chart" meta="chart@1 · ChartComponent.tsx · placed by the app builder" note="One aggregate (sum, count, average, min, max) per group: a field's value, or day, week or month. Three kinds: bar, line, pie.">
            <div className="grid gap-4 md:grid-cols-2">
              <ChartComponent
                title="By category (bar)"
                config={{ collection: "expenses", kind: "bar", x: { field: "category", bucket: "value" }, y: { aggregate: "sum", field: "amount" } }}
                series={BY_CATEGORY}
                colors={greenChart}
              />
              <ChartComponent
                title="By week (line)"
                config={{ collection: "expenses", kind: "line", x: { field: "date", bucket: "week" }, y: { aggregate: "sum", field: "amount" } }}
                series={BY_WEEK}
                colors={greenChart}
              />
              <ChartComponent
                title="Share by category (pie)"
                config={{ collection: "expenses", kind: "pie", x: { field: "category", bucket: "value" }, y: { aggregate: "sum", field: "amount" } }}
                series={BY_CATEGORY}
                colors={greenChart}
              />
            </div>
          </Entry>

          <Entry id="summary-card" meta="summary_card@1 · SummaryCard.tsx · placed by the app builder" note="One aggregate over a period: today, this week, this month or all time.">
            <div className="grid gap-4 sm:grid-cols-3">
              <SummaryCard title="Spent this month" config={{ collection: "expenses", label: "Spent", aggregate: "sum", field: "amount", period: "month" }} value={1240} field={amount} />
              <SummaryCard title="Entries this week" config={{ collection: "expenses", label: "Entries", aggregate: "count", period: "week" }} value={12} />
              <SummaryCard title="Average spend" config={{ collection: "expenses", label: "Average", aggregate: "avg", field: "amount", period: "all" }} value={32.6} field={amount} />
            </div>
          </Entry>

          <Entry id="calendar" meta="calendar@1 · CalendarComponent.tsx · placed by the app builder" note="The month, with each day's entries on it. For tables with a date.">
            <CalendarComponent title="This month" today={today} days={calendarDays(today)} titleField={EXPENSES.fields[0]} />
          </Entry>

          <Entry
            id="block-view"
            meta="custom@1 · CustomComponent.tsx · “Design a view” → From blocks"
            note="Composed by the model from a fixed vocabulary of blocks. Fast and cannot break, but every block view is made of the same shapes. Four compositions of it:"
          >
            <div className="space-y-6">
              {/* One per row at the width a view gets on an Overview column; narrower, the hero number and side-by-side stats crowd. */}
              <div className="grid max-w-xl gap-6">
                {BLOCK_VIEWS.map((v) => (
                  <div key={v.title} className="min-w-0 space-y-2">
                    <CustomComponent title={v.title} config={v.config} collection={v.collection} data={VIEW_DATA} colors={greenChart} />
                    <p className="px-1 text-xs text-ink-3">{v.what}</p>
                  </div>
                ))}
              </div>
              <div className="surface divide-y divide-line">
                {BLOCK_VOCABULARY.map(([block, what]) => (
                  <div key={block} className="flex flex-col gap-0.5 px-5 py-3 sm:flex-row sm:items-baseline sm:gap-4">
                    <span className="shrink-0 font-mono text-xs text-ink sm:w-32">{block}</span>
                    <span className="text-sm text-ink-2">{what}</span>
                  </div>
                ))}
              </div>
            </div>
          </Entry>
        </Group>

        <Group index={1}>
          {GENERATIVE_EXAMPLES.map((ex) => {
            const compiled = compileView(ex.source);
            return (
              <Entry
                key={ex.id}
                id={ex.id}
                meta="code@1 · CodeView.tsx · “Design a view” → Bespoke"
                note={
                  <>
                    <p>{ex.note}</p>
                    <p className="mt-2 rounded-[var(--radius-md)] bg-surface px-3 py-2 text-ink">
                      <span className="text-ink-3">Ask: </span>“{ex.prompt}”
                    </p>
                  </>
                }
              >
                {compiled.ok ? (
                  <CodeView
                    title={entries.get(ex.id) ?? ex.id}
                    js={compiled.js}
                    data={ex.data(today)}
                    fields={ex.fields}
                    theme={viewTheme(ex.color ? APP_THEMES[ex.color] : null)}
                    today={today}
                    example
                  />
                ) : (
                  <p className="text-sm text-bad">{compiled.errors.join("; ")}</p>
                )}
              </Entry>
            );
          })}
        </Group>
      </div>
    </div>
  );
}
