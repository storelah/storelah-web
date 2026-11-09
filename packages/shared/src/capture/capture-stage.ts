/**
 * A capture job's step in words, and how its card reads once it ended without a save, as the record button's capture
 * card shows them (src/components/CaptureDock.tsx, the Expo app's features/capture/JobCardStack.tsx). Pure (no React,
 * no network), so it is tested alone (agent/tests/capture-stages.test.ts, packages/shared/test/capture-stage.test.ts).
 */

import type { CaptureStep, StageDetail } from "../domain/dto";
import { NOTIFICATION_STATUS, type NotificationState } from "../logs/notification";
import { captureOutcome, EDIT_REFUSED, repeatsHold } from "./held-reason";
import type { CaptureCard } from "./queue-core";

/**
 * A capture job's step (CaptureStep: a CAPTURE_STAGES value, or "deciding", the name an older job wrote) and what it is
 * working on (StageDetail), as GET /api/captures/:id reports them. One definition, in the shared package.
 */
export type { CaptureStep, StageDetail };

/** "Expenses": the table a step names, else its app. */
const placeOf = (d: StageDetail | null | undefined) => d?.table || d?.app || null;
/** "Money": the app a routed entry went to, else its table. */
export const routedApp = (d: StageDetail | null | undefined) => d?.app || d?.table || null;

/**
 * The step in words, saying what the system is actually doing (never a guess ahead of it), in everyday words: "Working
 * out what you said", "Understanding what you want", "Choosing where to save", "Saving to Money" (routed: the app it
 * is going to, not saved yet), "Filling in the details", "Saving to Expenses"; before the first step is known, "Saving…", the word a
 * Notifications row uses for an entry still on its way (NOTIFICATION_STATUS.working).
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
      return "Choosing where to save";
    case "routed": {
      const app = routedApp(detail);
      return app ? `Saving to ${app}` : NOTIFICATION_STATUS.working;
    }
    case "extracting":
      return "Filling in the details";
    case "saving":
      return place ? `Saving to ${place}` : NOTIFICATION_STATUS.working;
    default:
      return NOTIFICATION_STATUS.working;
  }
}

/**
 * A card that ended without a save, as its Notifications row has it: the row's state, and its words. `refused`: it meant
 * to change something already saved, and the mic only adds; the card says so in full (EDIT_REFUSED), with a warning.
 */
export type Unsaved = { state: Extract<NotificationState, "needs" | "discarded" | "failed"> | "refused"; text: string };

/**
 * How a card that ended without a save (state "failed") reads, in its Notifications row's state and words
 * (NOTIFICATION_STATUS), so the card and the row never differ: what it waits on the person for ("needs": "Choose where
 * to save", "Add details", "Check this"; the queue's `needs`), that they "discarded" it ("Discarded"), that the mic
 * refused a change ("refused": EDIT_REFUSED, a warning haptic), else that it "failed" ("Couldn't save"). Only a failure
 * says it failed, and only a failure is drawn as one (red, an error haptic).
 */
export function unsavedOf(card: Pick<CaptureCard, "needs" | "discarded" | "result">): Unsaved {
  if (card.needs === "details") {
    return { state: "needs", text: card.result && repeatsHold(card.result.capture) ? NOTIFICATION_STATUS.check : NOTIFICATION_STATUS.details };
  }
  if (card.needs) return { state: "needs", text: NOTIFICATION_STATUS.choose };
  if (card.discarded) return { state: "discarded", text: NOTIFICATION_STATUS.discarded };
  if (card.result && captureOutcome(card.result.capture) === "edit_refused") return { state: "refused", text: EDIT_REFUSED };
  return { state: "failed", text: NOTIFICATION_STATUS.failed };
}
