/**
 * The "My data" view: one plain table per collection showing every field, newest first, with the
 * collection's "Add entry" form folded into the table header. It ignores the page's table and form
 * components (which may show a chosen subset of columns) and reads the entries straight from the
 * collection, so what is stored is exactly what is seen. A table the app keeps (locked) is read here only, with a line
 * above it saying where it changes: no add form and no delete, and a row the app added can't be selected
 * (TableComponent).
 */
import { Suspense } from "react";
import { unstable_rethrow } from "next/navigation";
import type { AppBundle, CollectionWithFields } from "@/lib/apps";
import { myDataConfig, pendingEntries } from "@/lib/apps";
import { countRecords, tablePage } from "@/lib/records";
import type { FormConfig } from "@/lib/registry/components";
import { decide } from "@storelah/shared/records/write-policy";
import { TableComponent } from "./TableComponent";

/** Runs one collection's query; a failed query becomes an error card for that collection only. */
async function loadTable(tenantId: string, col: CollectionWithFields, appConfig: unknown) {
  // The order Load more goes on in (GET /api/collections/[id]/rows), so its cursor follows this page.
  const config = myDataConfig(appConfig, col);
  try {
    const [page, total, pending] = await Promise.all([tablePage(tenantId, col, config), countRecords(tenantId, col.id), pendingEntries(tenantId, col.id)]);
    return { config, page, total, pending };
  } catch (e) {
    unstable_rethrow(e);
    console.error(e);
    return null;
  }
}

async function CollectionTable({
  tenantId,
  col,
  appConfig,
  addForm,
}: {
  tenantId: string;
  col: CollectionWithFields;
  appConfig: unknown;
  addForm: { title: string; config: FormConfig };
}) {
  const loaded = await loadTable(tenantId, col, appConfig);
  if (!loaded) {
    return (
      <div className="surface p-5 text-sm text-bad lg:col-span-2">
        <strong>{col.label}</strong> could not be loaded.
      </div>
    );
  }
  const open = decide({ policy: col.writePolicy, origin: "person", actor: "person", op: "insert" }).ok;
  const table = (
    <TableComponent
      rowsUrl={`/api/collections/${col.id}/rows`}
      deleteUrl={open ? `/api/collections/${col.id}/records/delete` : undefined}
      title={col.label}
      config={loaded.config}
      collection={col}
      initial={loaded.page}
      total={loaded.total}
      filling={loaded.pending}
      addForm={open ? addForm : undefined}
    />
  );
  if (col.writePolicy !== "locked") return table;
  // The app keeps these (Commitments, the Plan): they change through its own screens, which the web doesn't have.
  return (
    <div className="space-y-2">
      <p className="text-sm text-ink-3">Change these in the Storelah app</p>
      {table}
    </div>
  );
}

export function DataTables({ tenantId, bundle }: { tenantId: string; bundle: AppBundle }) {
  if (bundle.collections.length === 0) return <div className="surface-muted px-6 py-10 text-center text-sm text-ink-3">This app has no tables yet.</div>;
  // The app's own form for a collection, if it has one, keeps its field order and submit label; otherwise a plain one.
  const forms = new Map(
    bundle.components.filter((c) => c.type === "form" && c.valid).map((c) => [(c.config as FormConfig).collection, { title: c.title, config: c.config as FormConfig }]),
  );
  return (
    <div className="grid grid-cols-1 gap-4 *:min-w-0 max-sm:gap-8">
      {bundle.collections.map((col) => (
        <Suspense
          key={col.id}
          fallback={
            <div className="surface animate-pulse space-y-3 p-6" aria-hidden>
              <div className="h-3 w-28 rounded-full bg-surface-2" />
              {[90, 76, 62, 48, 34].map((w) => (
                <div key={w} className="h-3 rounded-full bg-surface" style={{ width: `${w}%` }} />
              ))}
            </div>
          }
        >
          <CollectionTable tenantId={tenantId} col={col} appConfig={bundle.app.config} addForm={forms.get(col.key) ?? { title: "Add entry", config: { collection: col.key } }} />
        </Suspense>
      ))}
    </div>
  );
}
