import { notFound } from "next/navigation";
import { DockSlot } from "@/components/DockSlot";
import { AppDataHeader } from "@/components/app-data/AppDataHeader";
import { ClaudeButton } from "@/components/app-data/ClaudeButton";
import { DataCard } from "@/components/app-data/DataCard";
import { DataNavProvider } from "@/components/app-data/DataNav";
import { headerPaper } from "@/components/app-data/colour";
import { dataTablePage, getAppBundle } from "@/lib/apps";
import { parseDataQuery } from "@/lib/data-query";
import { requirePageAccess } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { env } from "@/lib/env";
import { failureCode } from "@/lib/ingest/capture-log";
import { listConnections } from "@/lib/mcp/connections";
import { loadMoney } from "@/lib/money/store";
import { claudeConnections, claudeConnectUrl } from "@storelah/shared/mcp/connected-ais";
import { mcpResourceUrl } from "@storelah/shared/mcp/scopes";
import type { CommandFacts } from "@storelah/shared/money/commands";
import { tableDataOf, type TableField } from "@storelah/shared/templates/data-view";

export const dynamic = "force-dynamic";

type Search = { t?: string | string[]; q?: string | string[]; f?: string | string[]; period?: string | string[]; sort?: string | string[] };

/**
 * An app on the web is its data: the header in the app's colour (back, Connect Claude, the name, a tab per table) and
 * the shown table, read only, newest added first, with its search, filters and a column's order. Everything else (overview, recordings, structure,
 * adding and deleting) is the phone's. The URL holds it all, so the server reads only the table on screen:
 *
 *   ?t=<table key>   the tab (the app's first table without one)
 *   ?q= ?f= ?period= ?sort=   that table's search, filters, period and order (src/lib/data-query.ts); old `?view=`
 *                    links are ignored.
 *
 * The record button still files into this app (DockSlot), and a capture flies into the header (data-bin-target).
 */
export default async function AppPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Search> }) {
  const [{ slug }, search] = await Promise.all([params, searchParams]);
  const member = await requirePageAccess();
  const tenantId = await currentTenantId();
  const bundle = await getAppBundle(tenantId, slug);
  if (!bundle) notFound();
  const { app } = bundle;

  // A template's tables are the ones its Data lists (the phone's TemplateData); any other app shows all of its own.
  const data = tableDataOf(app.config);
  const templated = Object.keys(data).length > 0;
  const tables = templated ? bundle.collections.filter((c) => data[c.key]) : bundle.collections;
  const t = Array.isArray(search.t) ? search.t[0] : search.t;
  const col = tables.find((c) => c.key === t) ?? tables[0];
  const query = col ? parseDataQuery(search, col) : null;
  const tableData = col ? (data[col.key] ?? null) : null;

  const mcpUrl = mcpResourceUrl(env.publicBaseUrl());
  // Only a locked table's computed columns (On, Until, From) read the money engine's facts, and only these three parts.
  const computed = !!tableData?.columns.some((c) => "computed" in c);
  const [connections, money] = await Promise.all([
    // Without them Connect Claude reads as not connected; the table still draws.
    listConnections(member.userId, tenantId).catch((e: unknown) => {
      console.error(`[apps/page] could not list the connections on ${app.slug}'s page: ${failureCode(e)}`);
      return [];
    }),
    computed ? loadMoney(tenantId, app.slug) : null,
  ]);
  // The facts come first: a search on a table with computed columns matches the words they show (dataTablePage).
  const loaded = col && query ? await dataTablePage(tenantId, app.config, col, query, money) : null;
  // Claude's connections, as the phone's Connect sheet finds them.
  const claude = claudeConnections(connections);
  const facts: CommandFacts | null = money ? { ...money, sources: [], moneyIn: [], spending: [], postings: [], trashed: { commitments: [], plan: [] } } : null;

  return (
    <DataNavProvider>
      <AppDataHeader
        slug={app.slug}
        name={app.name}
        paper={headerPaper(app)}
        tables={tables.map((c) => ({ key: c.key, label: c.label, locked: c.writePolicy === "locked" }))}
        shown={col?.key ?? ""}
        claude={<ClaudeButton connectUrl={claudeConnectUrl(mcpUrl)} allows={claude.length ? [...new Set(claude.flatMap((c) => c.allows))] : null} />}
      />
      <div className="pt-8 sm:pt-10">
        {col && query && loaded ? (
          <DataCard
            key={col.id}
            collectionId={col.id}
            tableKey={col.key}
            label={col.label}
            fields={col.fields as unknown as TableField[]}
            dateField={col.dateFieldKey}
            data={tableData}
            facts={facts}
            initial={loaded.page}
            total={loaded.total}
            query={query}
          />
        ) : (
          <p className="rounded-3xl border border-line px-6 py-16 text-center text-[15px] text-ink-3">Nothing here yet</p>
        )}
      </div>
      {/* The record button, filing into this app (rendered once by the layout; see DockSlot). */}
      <DockSlot appId={app.id} />
    </DataNavProvider>
  );
}
