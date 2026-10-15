/**
 * Settling a held capture by voice (web HeldCaptureDrawer.tsx, the Expo app's held sheet): where the entry could go
 * and where it would go now, read from the capture as the pipeline left it and then from the agent's events about it.
 * Pure; the sheets keep the state and send the RPCs.
 */
import type { CaptureResponse, FieldLike } from "../domain/dto";
import type { TableOption } from "../capture/distribution";
import { heldPlaces } from "../capture/held-reason";
import { heldTurnId, type IngestColumn, type IngestEvent } from "./contracts";

/** The table the entry would be saved to now, and its columns. */
export type SettlePlace = { collectionId: string; table: string; app: string; columns: IngestColumn[] };

/** The held capture as the pipeline left it: its suggested tables, its own table, and the entry built for it. */
export function settleFromCapture(result: CaptureResponse): {
  options: TableOption[];
  place: SettlePlace | null;
  data: Record<string, unknown>;
} {
  const c = result.collection;
  return {
    options: heldPlaces(result.capture)
      .filter((p) => p.appName || p.label)
      .map((p) => ({ collectionId: p.collectionId, table: p.label, app: p.appName, p: p.probability })),
    place: c ? { collectionId: c.id, table: c.label, app: c.appName, columns: c.fields } : null,
    data: result.capture.entries?.[0] ?? {},
  };
}

/** The agent's latest word on this capture's entry (one event per turn id; each replaces the last). */
export function settleEvent(events: IngestEvent[], captureId: string): IngestEvent | null {
  const turnId = heldTurnId(captureId);
  return events.find((e) => e.turn_id === turnId) ?? null;
}

/** The entry is filed: the agent saved it, or confirmed it after a tap on Save. */
export const settledBy = (event: IngestEvent | null) => event?.status === "saved" || event?.status === "confirmed";

/** The agent's ranking of the tables, or null when this reply carried no table vote (the last ranking stays). */
export function eventOptions(event: IngestEvent | null): TableOption[] | null {
  if (!event?.alternatives.length) return null;
  return event.alternatives.map((a) => ({
    collectionId: a.collection_id,
    table: a.table,
    app: a.app,
    p: a.probability,
  }));
}

/** The table the agent names for the entry now, with its columns. */
export function eventPlace(event: IngestEvent | null): SettlePlace | null {
  if (!event?.collection_id || !event.table) return null;
  return { collectionId: event.collection_id, table: event.table, app: event.app ?? "", columns: event.columns };
}

/** A table tapped in the distribution, drawn at once with the columns the capture knows for it. */
export function pickedPlace(result: Pick<CaptureResponse, "suggestionFields">, option: TableOption): SettlePlace {
  const columns: IngestColumn[] = (result.suggestionFields?.[option.collectionId] ?? []).map((f: FieldLike) => ({
    key: f.key,
    label: f.label,
    type: f.type,
    options: f.options,
  }));
  return { collectionId: option.collectionId, table: option.table, app: option.app, columns };
}

/** Only the values that differ from the entry as drawn: what an edit sends. */
export function changedValues(next: Record<string, unknown>, draft: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== draft[k]));
}

/** Edits echoed back by the agent drop out, unless they were typed over since they were sent. */
export function unsentEdits(current: Record<string, unknown>, sent: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(current).filter(([k, v]) => !(k in sent) || sent[k] !== v));
}
