import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft01Icon } from "@hugeicons/core-free-icons";
import type { ReactNode } from "react";
import { CalendarComponent } from "@/components/renderer/CalendarComponent";
import { ChartComponent } from "@/components/renderer/ChartComponent";
import { FormComponent } from "@/components/renderer/FormComponent";
import { TableComponent } from "@/components/renderer/TableComponent";
import { Eyebrow, PageTitle } from "@/components/ui";
import { requirePageAccess } from "@/lib/access";
import { localToday } from "@/lib/format";
import { DOC_SECTIONS, type DocSection } from "./catalog";
import { AppTile } from "@/components/AppIcon";
import { APP_ICON_KEYS, APP_ICON_LABELS } from "@/lib/app-icons";
import { DocsNav } from "./DocsNav";
import { DOCS_SHOWN } from "@/lib/docs-shown";
import { burndownVariants, funnelVariants, heatmapVariants, stackedChartColorVariants, stackedChartVariants } from "./demos-charts";
import { colored, colorSlide, type PaletteName } from "./palettes";
import type { CalendarConfig, ChartConfig } from "@/lib/registry/components";
import { filterChipsVariants, kanbanVariants, upcomingVariants } from "./demos-lists";
import { goalVariants, leaderboardVariants, streakVariants, summaryCardVariants } from "./demos-metrics";
import { VariantCarousel, type DocVariant } from "./VariantCarousel";
import { BY_CATEGORY, BY_WEEK, calendarDays, EXPENSES, heatDays, TABLE_ROWS } from "./samples";

export const metadata: Metadata = { title: "Docs" };
export const dynamic = "force-dynamic";

const amount = EXPENSES.fields.find((f) => f.key === "amount");

/**
 * One component: anchored by the catalog id, its name and one live demo. Several examples share that one stage as
 * a carousel (VariantCarousel), never stacked copies. No description: the demo explains itself.
 */
function Entry({ id, title, variants }: { id: string; title: string; variants: DocVariant[] }) {
  return (
    <section id={id} className="scroll-mt-24 border-t border-line pt-8 first:border-t-0 first:pt-0">
      <VariantCarousel title={title} variants={variants} />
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

/**
 * One catalog section. A section with entries gets its title, then an entry per child, with a small label where the
 * kind changes (Inputs, Numbers, Charts…), each kind's entries ruled apart but not from their label. A single-entry section is the entry itself, under the section's title.
 */
function Group({ section, byId }: { section: DocSection; byId: Record<string, DocVariant[]> }) {
  if (!section.children) {
    const id = section.value ?? section.label;
    return (
      <section id={id} className="scroll-mt-24">
        <VariantCarousel title={section.label} variants={byId[id] ?? []} />
      </section>
    );
  }
  // Consecutive entries of one kind, in catalog order: [kind, entries][].
  const kinds: [string | undefined, typeof section.children][] = [];
  for (const c of section.children) {
    const last = kinds.at(-1);
    if (last && last[0] === c.kind) last[1].push(c);
    else kinds.push([c.kind, [c]]);
  }
  return (
    <div className="space-y-10">
      <h2 className="text-2xl font-normal tracking-tight text-ink">{section.label}</h2>
      {kinds.map(([kind, items]) => (
        <div key={kind ?? items[0].value} className="space-y-6">
          {kind ? <Eyebrow>{kind}</Eyebrow> : null}
          <div className="space-y-8">
            {items.map((c) => (
              <Entry key={c.value} id={c.value} title={c.label} variants={byId[c.value] ?? []} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** A chart example; with a palette, its colour version (`card: "color"`). */
const chart = (kind: "bar" | "line" | "pie", title: string, bucket: "value" | "week", look?: PaletteName) => {
  const config: ChartConfig = { collection: "expenses", kind, x: { field: bucket === "week" ? "date" : "category", bucket }, y: { aggregate: "sum", field: "amount" } };
  return <ChartComponent title={title} {...(look ? colored(config, look) : { config })} series={bucket === "week" ? BY_WEEK : BY_CATEGORY} />;
};

/** The calendar examples: agenda and heatmap; with a palette, their colour versions. */
const agenda = (today: string, look?: PaletteName) => {
  const config: CalendarConfig = { collection: "expenses", dateField: "date", titleField: "item" };
  return <CalendarComponent title="This month" today={today} days={calendarDays(today)} titleField={EXPENSES.fields[0]} {...(look ? colored(config, look) : {})} />;
};
const heatCalendar = (today: string, look?: PaletteName) => {
  const config: CalendarConfig = {
    collection: "expenses",
    dateField: "date",
    titleField: "item",
    style: "heatmap",
    heat: { aggregate: "sum", field: "amount", thresholds: [1, 50, 100, 200] },
  };
  return <CalendarComponent title="Daily spending" today={today} days={heatDays(today, "sum")} heatField={amount} {...(look ? colored(config, look) : { config })} />;
};

/** Every catalog entry's examples, by id. The page walks docSections(), so the order is the catalog's, not this map's. */
function demos(today: string): Record<string, DocVariant[]> {
  return {
    "app-icons": [
      {
        name: "All icons",
        wide: true,
        node: (
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {APP_ICON_KEYS.map((k) => (
              <AppTile key={k} icon={k} label={APP_ICON_LABELS[k]} />
            ))}
          </div>
        ),
      },
    ],
    form: [
      {
        name: "Add an entry",
        wide: true,
        node: (
          <Inert>
            <FormComponent title="Add an expense" config={{ collection: "expenses" }} collection={EXPENSES} />
          </Inert>
        ),
      },
    ],
    table: [
      {
        name: "Rows",
        wide: true,
        node: (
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
        ),
      },
    ],
    "filter-chips": filterChipsVariants(),
    "summary-card": summaryCardVariants(),
    goal: goalVariants(),
    streak: streakVariants(),
    leaderboard: leaderboardVariants(),
    chart: [
      { name: "Bar", node: chart("bar", "By category", "value") },
      { name: "Line", node: chart("line", "By week", "week") },
      { name: "Pie", node: chart("pie", "Share by category", "value") },
      ...stackedChartVariants(),
      { name: colorSlide("Bar", "blue"), node: chart("bar", "By category", "value", "blue") },
      { name: colorSlide("Line", "green"), node: chart("line", "By week", "week", "green") },
      { name: colorSlide("Pie", "purple"), node: chart("pie", "Share by category", "value", "purple") },
      ...stackedChartColorVariants(),
    ],
    funnel: funnelVariants(),
    heatmap: heatmapVariants(today),
    burndown: burndownVariants(today),
    calendar: [
      { name: "Agenda", node: agenda(today) },
      { name: "Heatmap", node: heatCalendar(today) },
      { name: colorSlide("Agenda", "blue"), node: agenda(today, "blue") },
      { name: colorSlide("Heatmap", "red"), node: heatCalendar(today, "red") },
    ],
    upcoming: upcomingVariants(today),
    kanban: kanbanVariants(),
  };
}

/**
 * The components docs (/docs): every component an app can have, with live examples, and the app icons. Reached from
 * the Templates page, which it sits under (the back link); not in the main navigation.
 */
export default async function DocsPage() {
  // Hidden for now (src/lib/docs-shown.ts): a 404 until DOCS_SHOWN is true again.
  if (!DOCS_SHOWN) notFound();
  // The page gates itself: the layout's gate does not run again on a client-side navigation.
  await requirePageAccess();
  const byId = demos(localToday());
  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-[220px_minmax(0,1fr)]">
      {/* Pinned on every size: at the top below lg (the phone header steps aside on this page), beside the page from lg. */}
      <aside className="sticky top-0 z-20 -mx-4 max-h-[calc(100dvh-1rem)] overflow-y-auto bg-bg/90 px-4 py-2 backdrop-blur-xl max-lg:shadow-[0_1px_0_var(--color-line)] sm:-mx-6 sm:px-6 lg:top-24 lg:mx-0 lg:max-h-[calc(100vh-7rem)] lg:self-start lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
        <DocsNav sections={DOC_SECTIONS} />
      </aside>

      <div className="min-w-0 space-y-16">
        <div className="space-y-3">
          <Link href="/templates" className="inline-flex items-center gap-1 rounded-[var(--radius-pill)] text-sm text-ink-3 transition-colors outline-none hover:text-ink focus-visible:ring-4 focus-visible:ring-surface-2">
            <HugeiconsIcon icon={ArrowLeft01Icon} size={16} strokeWidth={1.8} />
            Templates
          </Link>
          <PageTitle sub="Every component an app can have, and the icons it can wear, with live examples.">Docs</PageTitle>
        </div>

        {DOC_SECTIONS.map((section) => (
          <Group key={section.label} section={section} byId={byId} />
        ))}
      </div>
    </div>
  );
}
