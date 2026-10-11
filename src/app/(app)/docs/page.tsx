import type { Metadata } from "next";
import type { ReactNode } from "react";
import { CalendarComponent } from "@/components/renderer/CalendarComponent";
import { ChartComponent } from "@/components/renderer/ChartComponent";
import { FormComponent } from "@/components/renderer/FormComponent";
import { TableComponent } from "@/components/renderer/TableComponent";
import { Eyebrow, PageTitle } from "@/components/ui";
import { localToday } from "@/lib/format";
import { docSections, templateAnchor, TEMPLATES, type DocSection } from "./catalog";
import { AppIcon, AppTile } from "@/components/AppIcon";
import { TemplateCard } from "@/components/templates/TemplateCard";
import { pageMember } from "@/lib/access";
import { APP_ICON_KEYS, APP_ICON_LABELS, appIconOf } from "@/lib/app-icons";
import { currentTenantId } from "@/lib/db/tenant";
import { listPublishedDetails, type TemplateDetail } from "@/lib/templates/templates";
import { DocsNav } from "./DocsNav";
import { burndownVariants, funnelVariants, heatmapVariants, stackedChartColorVariants, stackedChartVariants } from "./demos-charts";
import { colored, colorSlide, type PaletteName } from "./palettes";
import type { CalendarConfig, ChartConfig } from "@/lib/registry/components";
import { filterChipsVariants, kanbanVariants, upcomingVariants } from "./demos-lists";
import { goalVariants, leaderboardVariants, streakVariants, summaryCardVariants } from "./demos-metrics";
import { VariantCarousel, type DocVariant } from "./VariantCarousel";
import { BY_CATEGORY, BY_WEEK, calendarDays, EXPENSES, heatDays, TABLE_ROWS } from "./samples";

export const metadata: Metadata = { title: "Blocks · storelah" };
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

/** The Templates section: one card per published template, each opening the template's own page. */
function Templates({ templates, today }: { templates: TemplateDetail[]; today: string }) {
  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-normal tracking-tight text-ink">{TEMPLATES}</h2>
      <div className="space-y-4">
        {templates.map((t) => (
          <TemplateCard key={t.slug} id={templateAnchor(t.slug)} template={t} today={today} />
        ))}
      </div>
    </div>
  );
}

/** The published templates, as the reader may see them (a visitor reads as no one). Never fails the page. */
async function readTemplates(): Promise<TemplateDetail[]> {
  try {
    return (await pageMember()) ? await listPublishedDetails(await currentTenantId()) : await listPublishedDetails();
  } catch {
    return [];
  }
}

export default async function DocsPage() {
  const today = localToday();
  const byId = demos(today);
  const templates = await readTemplates();
  const sections = docSections(
    templates.map((t) => ({ value: templateAnchor(t.slug), label: t.name, icon: <AppIcon icon={appIconOf({ slug: t.slug, name: t.name, icon: t.icon }).icon} size={18} /> })),
  );
  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-[220px_minmax(0,1fr)]">
      {/* Pinned on every size: at the top below lg (the phone header steps aside on this page), beside the page from lg. */}
      <aside className="sticky top-0 z-20 -mx-4 max-h-[calc(100dvh-1rem)] overflow-y-auto bg-bg/90 px-4 py-2 backdrop-blur-xl max-lg:shadow-[0_1px_0_var(--color-line)] sm:-mx-6 sm:px-6 lg:top-24 lg:mx-0 lg:max-h-[calc(100vh-7rem)] lg:self-start lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
        <DocsNav sections={sections} />
      </aside>

      <div className="min-w-0 space-y-16">
        <PageTitle sub="Templates to start an app from, and every component an app can have, with live examples.">Blocks</PageTitle>

        {sections.map((section) =>
          section.label === TEMPLATES ? <Templates key="templates" templates={templates} today={today} /> : <Group key={section.label} section={section} byId={byId} />,
        )}
      </div>
    </div>
  );
}
