/**
 * Why a capture is held (status needs_confirmation), in plain words, from what its `decision` recorded. Two writers
 * hold a capture, for different reasons:
 *
 *  - the record button's pipeline (src/lib/ai/pipeline.ts, `decision.suggestions`): only ever because it is not sure
 *    where the entry goes. Either no table won but it looks like an entry anyway, or a table won under
 *    CAPTURE_HOLD_BELOW. It never holds for missing details (whatever validates is saved);
 *  - the voice agent (agent/router/decide.ts, `decision.agent`): when it asked which table ("Expenses or Workouts?",
 *    `candidateKeys`), or the table was clear but a required detail was missing or unclear (`missing`, `question`).
 *
 * `short` is the Logs row's words ("Pick an app"); `line` is the one-line reason the confirm card leads with.
 */
import type { Capture, Field } from "@/lib/db/schema";

type Decision = {
  agent?: boolean;
  suggestions?: { appName: string; label: string }[];
  candidateKeys?: string[];
  missing?: string[];
  question?: string;
};

export type HeldReason = { kind: "place" | "missing" | "unclear"; short: string; line: string };

/** "Money › Expenses", or just "Expenses" when the table is named like its app. */
export const placeName = (app: string, table: string) => (!app || app === table ? table : `${app} › ${table}`);

/** The distinct places a held capture offers (the pipeline can offer the same table twice). */
export function heldPlaces(capture: Pick<Capture, "decision">): { appName: string; label: string }[] {
  const all = ((capture.decision ?? {}) as Decision).suggestions ?? [];
  return all.slice(0, 2).filter((s, n, list) => list.findIndex((o) => o.appName === s.appName && o.label === s.label) === n);
}

/** `fields`: the held table's columns, to name missing details by their labels (else by their keys, humanised). */
export function heldReason(capture: Pick<Capture, "decision" | "collectionId">, fields: Field[] = []): HeldReason {
  const d = (capture.decision ?? {}) as Decision;
  const pickApp: HeldReason = { kind: "place", short: "Pick an app", line: "Not sure which app this belongs to" };
  if (d.agent) {
    if (d.missing?.length) {
      const names = d.missing.map((k) => fields.find((f) => f.key === k)?.label ?? humanise(k));
      return { kind: "missing", short: "Missing details", line: `Some details are missing: ${names.join(", ")}` };
    }
    if ((d.candidateKeys?.length ?? 0) > 1 || !capture.collectionId) return pickApp;
    return { kind: "unclear", short: "Needs confirming", line: d.question ? `Asked: “${d.question}”` : "Something in it was unclear" };
  }
  const places = heldPlaces(capture);
  if (places.length > 1) return pickApp;
  if (places.length === 1) return { kind: "place", short: "Check the app", line: `Not sure ${places[0].appName || places[0].label} is the right app` };
  // Older captures (an overall confidence threshold, before suggestions were stored): still a doubt about the place.
  return { kind: "place", short: "Needs confirming", line: "Not sure where this goes" };
}

const humanise = (key: string) => key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
