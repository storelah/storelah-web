/**
 * A session opened on a held web capture (DispatchMetadata `captureId`): the record button could not tell where an entry
 * goes (status needs_confirmation, src/lib/ai/pipeline.ts), so it opened a drawer and a voice session to settle it.
 *
 * The capture becomes the session's pending entry, as if the agent had just asked about it: the open question names the
 * pipeline's suggested tables, and the entry the pipeline built for each is kept (`seeded`), so the person's reply only
 * has to pick the table or fill a gap. Saving confirms that capture row (writeRecord `heldCaptureId`); no second row.
 */
import { and, eq } from "drizzle-orm";
import { withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import type { CaptureSuggestion } from "@/lib/ai/pipeline";
import { heldTurnId, type Alternative, type PendingRecord, type SchemaSnapshot, type TableCtx } from "../contracts";
import { askTable } from "../router/templates";

export type HeldEntry = {
  pending: PendingRecord;
  /** The likeliest table and the entry as it would be saved there: what the page shows first. */
  table: TableCtx | null;
  data: Record<string, unknown>;
  alternatives: Alternative[];
};

/** Null when the capture is gone or no longer waiting (confirmed or discarded meanwhile, say from Notifications). */
export async function loadHeldCapture(tenantId: string, captureId: string, schema: SchemaSnapshot): Promise<HeldEntry | null> {
  const [cap] = await withTenant(tenantId, (tx) =>
    tx
      .select({ status: t.captures.status, transcript: t.captures.transcript, decision: t.captures.decision, entries: t.captures.entries, collectionId: t.captures.collectionId })
      .from(t.captures)
      .where(and(eq(t.captures.tenantId, tenantId), eq(t.captures.id, captureId)))
      .limit(1),
  );
  if (!cap || cap.status !== "needs_confirmation") return null;

  const byId = (id: string | null) => schema.tables.find((x) => x.collectionId === id);
  const suggestions = (cap.decision as { suggestions?: CaptureSuggestion[] } | null)?.suggestions ?? [];
  // The capture's own table and rows first (they are the first suggestion), then the other suggestions.
  const offered: { table: TableCtx; p: number; data: Record<string, unknown> }[] = [];
  const own = byId(cap.collectionId);
  if (own) offered.push({ table: own, p: suggestions.find((s) => s.collectionId === own.collectionId)?.probability ?? 0, data: cap.entries?.[0] ?? {} });
  for (const s of suggestions) {
    const table = byId(s.collectionId);
    if (table && !offered.some((o) => o.table.key === table.key)) offered.push({ table, p: s.probability, data: s.entries[0] ?? {} });
  }

  const candidates = offered.slice(0, 2).map((o) => o.table);
  const question = askTable(candidates);
  const pending: PendingRecord = {
    turnId: heldTurnId(captureId),
    transcript: cap.transcript ?? "",
    tableKey: null,
    candidateKeys: candidates.map((c) => c.key),
    data: {},
    missing: [],
    question,
    createdAt: Date.now(),
    captureId,
    seeded: Object.fromEntries(offered.map((o) => [o.table.key, o.data])),
  };
  return {
    pending,
    table: offered[0]?.table ?? null,
    data: offered[0]?.data ?? {},
    alternatives: offered.map((o) => ({ table: o.table.label, tableKey: o.table.key, collectionId: o.table.collectionId, app: o.table.app.name, probability: o.p })),
  };
}
