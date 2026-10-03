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
import { BLOCKS, BY_CATEGORY, BY_WEEK, calendarDays, EXPENSES, heatDays, TABLE_ROWS, VIEW_DATA } from "./samples";

export const metadata: Metadata = { title: "Components · storelah" };

const amount = EXPENSES.fields.find((f) => f.key === "amount");
const entries = new Map(DOC_SECTIONS.flatMap((s) => s.children.map((c) => [c.value, c.label] as const)));

/** One component: anchored by the catalog id, with what it is and a live demo. */
function Entry({ id, note, children }: { id: string; note: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 space-y-4 border-t border-line pt-8">
      <div className="space-y-1">
        <h3 className="text-xl font-normal tracking-tight text-ink">{entries.get(id)}</h3>
        <div className="text-sm text-ink-2">{note}</div>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

/** One named variant of a component: its name, what sets it apart, and the demo. */
function Variant({ name, what, children }: { name: string; what?: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-baseline gap-x-2 px-1">
        <span className="text-sm font-medium text-ink">{name}</span>
        {what && <span className="text-xs text-ink-3">{what}</span>}
      </div>
      {children}
    </div>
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

function Group({ index, eyebrow, children }: { index: number; eyebrow: string; children: ReactNode }) {
  const s = DOC_SECTIONS[index];
  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <Eyebrow>{eyebrow}</Eyebrow>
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

        <Group index={0} eyebrow="01 · Non-generative">
          <Entry id="form" note="Inputs for a table's fields; saves one entry. One per table. Inert here, so nothing is saved.">
            <Inert>
              <FormComponent title="Add an expense" config={{ collection: "expenses" }} collection={EXPENSES} />
            </Inert>
          </Entry>

          <Entry id="table" note="A table's entries, a page at a time, with chosen columns and sort. Inert here.">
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

          <Entry id="chart" note="One aggregate (sum, count, average, min, max) per group: a field's value, or day, week or month. Three kinds: bar, line, pie.">
            <div className="grid gap-4 md:grid-cols-2">
              <Variant name="Bar" what="Categories or periods side by side.">
                <ChartComponent
                title="By category"
                config={{ collection: "expenses", kind: "bar", x: { field: "category", bucket: "value" }, y: { aggregate: "sum", field: "amount" } }}
                series={BY_CATEGORY}
              />
              </Variant>
              <Variant name="Line" what="A trend over days, weeks or months.">
                <ChartComponent
                title="By week"
                config={{ collection: "expenses", kind: "line", x: { field: "date", bucket: "week" }, y: { aggregate: "sum", field: "amount" } }}
                series={BY_WEEK}
              />
              </Variant>
              <Variant name="Pie" what="Shares of a whole.">
                <ChartComponent
                title="Share by category"
                config={{ collection: "expenses", kind: "pie", x: { field: "category", bucket: "value" }, y: { aggregate: "sum", field: "amount" } }}
                series={BY_CATEGORY}
              />
              </Variant>
            </div>
          </Entry>

          <Entry id="summary-card" note="One aggregate over a period: today, this week, this month or all time.">
            <div className="grid gap-4 sm:grid-cols-3">
              <SummaryCard title="Spent this month" config={{ collection: "expenses", label: "Spent", aggregate: "sum", field: "amount", period: "month" }} value={1240} field={amount} />
              <SummaryCard title="Entries this week" config={{ collection: "expenses", label: "Entries", aggregate: "count", period: "week" }} value={12} />
              <SummaryCard title="Average spend" config={{ collection: "expenses", label: "Average", aggregate: "avg", field: "amount", period: "all" }} value={32.6} field={amount} />
            </div>
          </Entry>

          <Entry id="calendar" note="The month, for tables with a date. Two styles, chosen by the builder.">
            <div className="grid max-w-xl gap-8">
              <Variant name="Agenda" what="Default. Each day lists its newest entries and how many more.">
                <CalendarComponent title="This month" today={today} days={calendarDays(today)} titleField={EXPENSES.fields[0]} />
              </Variant>
              <Variant name="Heatmap · entries" what="Each day shaded by how many entries it has. Shades split the month's busiest day into quarters.">
                <CalendarComponent title="Activity" today={today} days={heatDays(today, "count")} config={{ style: "heatmap", heat: { aggregate: "count" } }} />
              </Variant>
              <Variant name="Heatmap · amount" what="Each day shaded by its total of a number field, here spending, with set thresholds.">
                <CalendarComponent
                  title="Daily spending"
                  today={today}
                  days={heatDays(today, "sum")}
                  config={{ style: "heatmap", heat: { aggregate: "sum", field: "amount", thresholds: [1, 50, 100, 200] } }}
                  heatField={amount}
                />
              </Variant>
              <p className="px-1 text-xs text-ink-3">
                Heatmaps use five levels: empty, then four shades of the app&apos;s colour. Up to four thresholds set where each shade starts; without them the month&apos;s
                highest day is split into quarters. More shades than that are hard to tell apart.
              </p>
            </div>
          </Entry>

        </Group>

        <Group index={1} eyebrow="01 · Non-generative">
          {BLOCKS.map((block) => (
            <Entry key={block.id} id={block.id} note={block.note}>
              <div className={block.cols === 2 ? "grid gap-6 md:grid-cols-2" : "grid max-w-xl gap-6"}>
                {block.variants.map((v) => (
                  <Variant key={v.name} name={v.name} what={v.what}>
                    <CustomComponent title={entries.get(block.id) ?? ""} config={v.config} collection={v.collection ?? EXPENSES} data={VIEW_DATA} />
                  </Variant>
                ))}
              </div>
            </Entry>
          ))}
        </Group>

        <Group index={2} eyebrow="02 · Generative">
          {GENERATIVE_EXAMPLES.map((ex) => {
            const compiled = compileView(ex.source);
            return (
              <Entry
                key={ex.id}
                id={ex.id}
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
