/**
 * A capture job's step in words, as the record button's capture card shows it (src/components/CaptureDock.tsx). Pure
 * (no React, no network), so it is tested alone (agent/tests/capture-stages.test.ts).
 */

/**
 * A capture job's step as GET /api/captures/:id reports it (captures.stage, src/lib/ingest/stages.ts). The job writes
 * each step as it STARTS: transcribing → understanding → routed (a table won: the card counts it saved) or filing
 * (held: the closest table) → extracting → saving. "deciding" is the name an older job wrote; it is still read.
 */
export type CaptureStep = "transcribing" | "understanding" | "filing" | "routed" | "extracting" | "saving" | "deciding";
/**
 * What a step is working on (GET /api/captures/:id `stageDetail`): the table and app it is filing in or saving to; from
 * `routed` on also the app's slug (where the card flies) and the table's id.
 */
export type StageDetail = { table?: string | null; app?: string | null; appSlug?: string | null; collectionId?: string | null };

/** "Expenses": the table a step names, else its app. */
const placeOf = (d: StageDetail | null | undefined) => d?.table || d?.app || null;
/** "Money": the app a routed entry went to, else its table. */
export const routedApp = (d: StageDetail | null | undefined) => d?.app || d?.table || null;

/**
 * The step in words, saying what the system is actually doing (never a guess ahead of it): "Working out what you said",
 * "Understanding what you want", "Filing in Expenses", "Saved to Money" (routed: the app it went to), "Filling in the
 * details", "Saving to Expenses".
 */
export function stepLabel(stage: CaptureStep | null | undefined, detail?: StageDetail | null): string {
  const place = placeOf(detail);
  switch (stage) {
    case "transcribing":
      return "Working out what you said";
    case "understanding":
    case "deciding":
      return "Understanding what you want";
    case "filing":
      return place ? `Filing in ${place}` : "Choosing where it goes";
    case "routed":
      return `Saved to ${routedApp(detail) ?? "your app"}`;
    case "extracting":
      return "Filling in the details";
    case "saving":
      return place ? `Saving to ${place}` : "Saving";
    default:
      return "Working on it";
  }
}
