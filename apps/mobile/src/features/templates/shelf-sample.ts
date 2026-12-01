// What the template page's little Shelf shows besides the template's own poster (board v103 SCREENS.template,
// homeInner(true)): every Storelah template as it would stand on Home, To-do's poster after Expenses', the reminders
// line over them, and Recently added's newest rows under them. All of it is worked out from the templates' own samples
// (Aina's month, Lim's week) on the preview's day, as Home works it out from an account's apps: never live data.
// No React: plain functions over the samples, tested alone (__tests__/templates/home-preview.test.tsx).
import type { ResponseOf } from "@storelah/shared/api/contracts";
import type { MoneyFacts } from "@storelah/shared/money/values";
import { today as todayOf } from "@storelah/shared/money/values";
import { addDays } from "@storelah/shared/money/ymd";
import { moneyItems } from "@storelah/shared/notify/up-next";
import type { TableRow } from "@storelah/shared/records/component-data";
import { previewRecords, wireCollection } from "@storelah/shared/templates/preview-overview";
import { previewTables } from "@storelah/shared/templates/preview-data";
import type { TemplateSpec } from "@storelah/shared/templates/spec";
import { TO_DO_SPEC } from "@storelah/shared/templates/todo";
import { limSample } from "@storelah/shared/templates/todo-sample";

import { THIS_WEEK } from "@/features/home/AppsPage";
import { recentRows, recentSources, type RecentRow } from "@/features/home/recent";
import type { ShelfApp } from "@/features/home/Shelf";
import { mondayOf } from "@/features/home/up-next";

type App = ResponseOf<"apps">["apps"][number];

/** The prototype's clock on the sample's day (`poc.html` 9:41): how long ago each row was added. */
export const SAMPLE_CLOCK = "09:41";

/** To-do as its template page draws it (src/lib/templates/defaults.ts): Lim's two lists around `today`. */
export function todoSampleSpec(today: string): TemplateSpec {
  const lim = limSample(today);
  return {
    ...TO_DO_SPEC,
    preview: {
      today,
      records: { work: lim.work.rows, personal: lim.personal.rows },
      added: { work: lim.work.added, personal: lim.personal.added },
    },
  };
}

/** Lim's open to-dos, each with its day: what his poster and the reminders count. */
function openTodos(today: string): { date: string }[] {
  const lim = limSample(today);
  return [...lim.work.rows, ...lim.personal.rows].flatMap((r) => (!r.done && r.date ? [{ date: r.date }] : []));
}

/** To-do's poster on the sample Shelf (AppsPage posterOf): how many of Lim's are still to do this week. */
export function todoSamplePoster(today: string): ShelfApp {
  const monday = mondayOf(today);
  const next = addDays(monday, 7);
  const left = openTodos(today).filter((t) => t.date >= monday && t.date < next).length;
  return {
    slug: "todo",
    name: TO_DO_SPEC.app.name,
    templateSlug: "todo",
    figure: String(left),
    caption: THIS_WEEK,
    action: null,
  };
}

/**
 * The reminders line's count on the sample Shelf, as Home's (shared upNextItems): To-do's overdue and today's open
 * to-dos (tomorrow's only when none are due today, TODO_NOTIFY), and what Aina's day and pay month add (moneyItems).
 */
export function sampleReminders(today: string, facts: MoneyFacts | null, expensesName: string): number {
  const open = openTodos(today);
  const late = open.filter((t) => t.date < today).length;
  const due = open.filter((t) => t.date === today).length;
  const tomorrow = due ? 0 : open.filter((t) => t.date === addDays(today, 1)).length;
  const money = facts
    ? moneyItems({
        appSlug: "personal-finance",
        appName: expensesName,
        now: todayOf(facts),
        currency: facts.state.currency,
      }).length
    : 0;
  return late + due + tomorrow + money;
}

/** A template's sample as an app on Home: its tables with their sample rows, read as Recently added reads an app's. */
function sampleApp(spec: TemplateSpec, slug: string, today: string): { app: App; rows: Map<string, TableRow[]> } {
  const tables = previewTables(spec, previewRecords(spec, today), today);
  const rows = new Map<string, TableRow[]>();
  const collections = [...tables.values()].map((table) => {
    rows.set(
      table.col.key,
      table.entries.map((e) => ({
        id: `${slug}-${e.id}`,
        seq: e.seq,
        data: e.data,
        source: "form",
        createdAt: new Date(e.created).toISOString(),
      })),
    );
    return wireCollection(table.col);
  });
  const app: App = {
    id: slug,
    slug,
    name: spec.app.name,
    description: spec.app.description,
    color: null,
    themed: true,
    icon: null,
    iconColor: null,
    templateSlug: slug,
    config: { layout: spec.layout },
    createdAt: new Date(0).toISOString(),
    collections,
  };
  return { app, rows };
}

/**
 * Recently added on the sample Shelf: every template's sample rows in one list, newest added first, `count` of them
 * (features/home/recent.ts recentRows, as Home lists an account's).
 */
export function sampleRecent(
  templates: readonly { spec: TemplateSpec; slug: string }[],
  today: string,
  count: number,
): RecentRow[] {
  const reads = templates.flatMap(({ spec, slug }) => {
    const { app, rows } = sampleApp(spec, slug, today);
    return recentSources(app).map((source) => ({ source, rows: rows.get(source.table.key) ?? [] }));
  });
  return recentRows(reads, today, Date.parse(`${today}T${SAMPLE_CLOCK}:00+08:00`)).slice(0, count);
}
