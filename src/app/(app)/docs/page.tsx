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
import { PromptedExample } from "./PromptedExample";
import { AppTile } from "@/components/AppIcon";
import { APP_ICON_KEYS, APP_ICON_LABELS } from "@/lib/app-icons";
import { DocsNav } from "./DocsNav";
import { GENERATIVE_EXAMPLES } from "./generative-examples";
import { BLOCKS, BY_CATEGORY, BY_WEEK, calendarDays, EXPENSES, heatDays, TABLE_ROWS, VIEW_DATA } from "./samples";

export const metadata: Metadata = { title: "Components · storelah" };

const amount = EXPENSES.fields.find((f) => f.key === "amount");
const entries = new Map(DOC_SECTIONS.flatMap((s) => s.children.map((c) => [c.value, c.label] as const)));

/** One component: anchored by the catalog id, its name and a live demo. No description: the demo explains itself. */
function Entry({ id, children }: { id: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 space-y-4 border-t border-line pt-8">
      <h3 className="text-xl font-normal tracking-tight text-ink">{entries.get(id)}</h3>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

/** One named variant of a component: its name over the demo. */
function Variant({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-2">
      <p className="px-1 text-sm font-medium text-ink">{name}</p>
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
      </div>
      {children}
    </div>
  );
}

export default function DocsPage() {
  const today = localToday();
  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-[220px_minmax(0,1fr)]">
      {/* Pinned on every size: at the top below lg (the phone header steps aside on this page), beside the page from lg. */}
      <aside className="sticky top-0 z-20 -mx-4 max-h-[calc(100dvh-1rem)] overflow-y-auto bg-bg/90 px-4 py-2 backdrop-blur-xl max-lg:shadow-[0_1px_0_var(--color-line)] sm:-mx-6 sm:px-6 lg:top-24 lg:mx-0 lg:max-h-[calc(100vh-7rem)] lg:self-start lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
        <DocsNav />
      </aside>

      <div className="min-w-0 space-y-16">
        <PageTitle sub="Every component an app can have, with live examples.">Components docs</PageTitle>

        <Group index={0} eyebrow="00 · Apps">
          <Entry id="app-icons">
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
              {APP_ICON_KEYS.map((k) => (
                <AppTile key={k} icon={k} label={APP_ICON_LABELS[k]} />
              ))}
            </div>
          </Entry>
        </Group>

        <Group index={1} eyebrow="01 · Non-generative">
          <Entry id="form">
            <Inert>
              <FormComponent title="Add an expense" config={{ collection: "expenses" }} collection={EXPENSES} />
            </Inert>
          </Entry>

          <Entry id="table">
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

          <Entry id="chart">
            <div className="grid gap-4 md:grid-cols-2">
              <Variant name="Bar">
                <ChartComponent
                title="By category"
                config={{ collection: "expenses", kind: "bar", x: { field: "category", bucket: "value" }, y: { aggregate: "sum", field: "amount" } }}
                series={BY_CATEGORY}
              />
              </Variant>
              <Variant name="Line">
                <ChartComponent
                title="By week"
                config={{ collection: "expenses", kind: "line", x: { field: "date", bucket: "week" }, y: { aggregate: "sum", field: "amount" } }}
                series={BY_WEEK}
              />
              </Variant>
              <Variant name="Pie">
                <ChartComponent
                title="Share by category"
                config={{ collection: "expenses", kind: "pie", x: { field: "category", bucket: "value" }, y: { aggregate: "sum", field: "amount" } }}
                series={BY_CATEGORY}
              />
              </Variant>
            </div>
          </Entry>

          <Entry id="summary-card">
            <div className="grid gap-4 sm:grid-cols-3">
              <SummaryCard title="Spent this month" config={{ collection: "expenses", label: "Spent", aggregate: "sum", field: "amount", period: "month" }} value={1240} field={amount} />
              <SummaryCard title="Entries this week" config={{ collection: "expenses", label: "Entries", aggregate: "count", period: "week" }} value={12} />
              <SummaryCard title="Average spend" config={{ collection: "expenses", label: "Average", aggregate: "avg", field: "amount", period: "all" }} value={32.6} field={amount} />
            </div>
          </Entry>

          <Entry id="calendar">
            <div className="grid max-w-xl gap-8">
              <Variant name="Agenda">
                <CalendarComponent title="This month" today={today} days={calendarDays(today)} titleField={EXPENSES.fields[0]} />
              </Variant>
              <Variant name="Heatmap">
                <CalendarComponent
                  title="Daily spending"
                  today={today}
                  days={heatDays(today, "sum")}
                  config={{ style: "heatmap", heat: { aggregate: "sum", field: "amount", thresholds: [1, 50, 100, 200] } }}
                  heatField={amount}
                />
              </Variant>
            </div>
          </Entry>

        </Group>

        <Group index={2} eyebrow="01 · Non-generative">
          {BLOCKS.map((block) => (
            <Entry key={block.id} id={block.id}>
              <div className={block.cols === 2 ? "grid gap-6 md:grid-cols-2" : "grid max-w-xl gap-6"}>
                {block.variants.map((v) => (
                  <Variant key={v.name} name={v.name}>
                    <CustomComponent title={entries.get(block.id) ?? ""} config={v.config} collection={v.collection ?? EXPENSES} data={VIEW_DATA} />
                  </Variant>
                ))}
              </div>
            </Entry>
          ))}
        </Group>

        <Group index={3} eyebrow="02 · Generative">
          {GENERATIVE_EXAMPLES.map((ex) => {
            const compiled = compileView(ex.source);
            return (
              <Entry key={ex.id} id={ex.id}>
                <PromptedExample prompt={ex.prompt}>
                {compiled.ok ? (
                  <CodeView
                    title=""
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
                </PromptedExample>
              </Entry>
            );
          })}
        </Group>
      </div>
    </div>
  );
}
