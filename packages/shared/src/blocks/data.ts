/**
 * A `blocks` card's data in two halves, so the server (src/lib/blocks-data.ts, on Postgres) and a template preview
 * (../templates/preview-data.ts, in memory) build the same body:
 *
 *  - planBlocks: the engine values for today, the pages to send and every read to run, each with its days.
 *  - finishBlocks: the reads' results put in their places, as the data route sends them (BlocksData).
 *
 * Pages: the current page and its neighbours in the window, or the one page asked for (`?page=`); on Home
 * (`?surface=home`), the current page only. The money engine adds its own figures to a pay month's page.
 */
import { payMonth, today as todayValues, type MoneyFacts } from "../money/values";
import type { Ymd } from "../money/ymd";
import type { BlockReadResult, BlocksData, BlocksPage } from "../records/component-data";
import type { BlocksConfig } from "../registry/types/blocks";
import { aroundCurrent, inWindow, pageOf, pageWindow, readRange, wirePayMonth, wireToday, type PageInfo, type PageKey, type PageWindow, type ReadPeriod } from "./pages";

export type BlockRead = {
  table?: string;
  kind: "value" | "series" | "rows";
  aggregate?: "sum" | "count" | "avg" | "min" | "max";
  field?: string;
  groupBy?: { field: string; bucket: "value" | "day" | "week" | "month" };
  period?: ReadPeriod;
  filters?: { field: string; op: string; value?: string | number | boolean }[];
  sort?: { field: string; direction: "asc" | "desc" };
  limit?: number;
};

/** One read to run: its table, and the days it covers (`from` null: everything up to `to`; null: all days). */
export type ReadJob = { id: string; name: string; table: string; read: BlockRead; range: { from: Ymd | null; to: Ymd } | null; page: PageKey | null };

export type BlocksPlan = {
  now?: Record<string, unknown>;
  window?: PageWindow;
  pages: { key: PageKey; page: BlocksPage["page"] }[];
  jobs: ReadJob[];
};

export type PlanOptions = { today: Ymd; facts?: MoneyFacts | null; page?: PageKey | null; surface?: "home" };

/** A page key that isn't in the card's window. */
export class PageNotFound extends Error {}

const isPageRead = (r: BlockRead) => r.period?.offset === "page";

/** What to read and send for a card. Throws when the card names engine values and there are no facts. */
export function planBlocks(config: BlocksConfig, opts: PlanOptions): BlocksPlan {
  const { today } = opts;
  const facts = config.values ? opts.facts : null;
  if (config.values && !facts) throw new Error(`${config.key} reads the money engine, and this app has none`);
  const state = opts.facts?.state ?? null;
  const reads = Object.entries((config.reads ?? {}) as Record<string, BlockRead>);
  const jobs: ReadJob[] = [];
  const plan: BlocksPlan = { pages: [], jobs };
  if (config.values?.now === "money.today" && facts) plan.now = wireToday(todayValues(facts));

  const tableOf = (r: BlockRead) => r.table ?? config.collection;
  for (const [name, read] of reads) {
    if (isPageRead(read)) continue;
    jobs.push({ id: name, name, table: tableOf(read), read, range: readRange(read.period, today, null, state), page: null });
  }
  const pages = config.pages;
  if (!pages) return plan;
  const window = pageWindow(pages, today, state);
  plan.window = window;
  let keys: PageKey[];
  if (opts.page !== undefined && opts.page !== null) {
    if (!inWindow(pages.by, window, opts.page)) throw new PageNotFound(`No page ${opts.page}`);
    keys = [opts.page];
  } else keys = opts.surface === "home" ? [window.current] : aroundCurrent(pages.by, window);
  for (const key of keys) {
    const info: PageInfo = pageOf(pages.by, key, state);
    const page = config.values?.page === "money.payMonth" && facts ? { ...wirePayMonth(payMonth(facts, Number(key))), key: info.key, from: info.from, to: info.to, name: info.name } : info;
    plan.pages.push({ key, page: page as BlocksPage["page"] });
    for (const [name, read] of reads) {
      if (!isPageRead(read)) continue;
      jobs.push({ id: `${key}:${name}`, name, table: tableOf(read), read, range: readRange(read.period, today, info, state), page: key });
    }
  }
  return plan;
}

/** The card's data, from its plan and each job's result by job id. */
export function finishBlocks(plan: BlocksPlan, results: Readonly<Record<string, BlockReadResult>>): BlocksData {
  const data: BlocksData = { reads: {} };
  if (plan.now) data.now = plan.now;
  for (const job of plan.jobs) if (job.page === null) data.reads[job.name] = results[job.id];
  if (plan.window) {
    data.window = plan.window;
    data.pages = Object.fromEntries(
      plan.pages.map(({ key, page }) => {
        const reads = Object.fromEntries(plan.jobs.filter((j) => j.page === key).map((j) => [j.name, results[j.id]]));
        return [String(key), { page, reads }];
      }),
    );
  }
  return data;
}
