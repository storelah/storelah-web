/**
 * A capture job's step in words, and how its card reads once it ended without a save, as the record button's capture
 * card shows them (src/components/CaptureDock.tsx, the Expo app's features/capture/JobCardStack.tsx). Pure (no React,
 * no network), so it is tested alone (agent/tests/capture-stages.test.ts, packages/shared/test/capture-stage.test.ts).
 */

import type { CaptureStep, StageDetail } from "../domain/dto";
import { NOTIFICATION_STATUS, type NotificationState } from "../logs/notification";
import { captureOutcome, CHANGE_LOCKED, CHANGE_REFUSED, EDIT_REFUSED, repeatsHold, type ChangeRefusal } from "./held-reason";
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
 * The capture card's checkpoints (`poc.html` v70 MIC_LIVE_STEPS, the Expo app's JobCardStack.tsx): each stage's word
 * while it works and once it is done, under the checkpoint that closes it on the card's bar.
 */
export const CARD_STAGES = [
  { now: "Sending", done: "Sent" },
  { now: "Understanding", done: "Understood" },
  { now: "Saving", done: "Saved" },
] as const;

/** The checkpoint a card is working toward (an index of CARD_STAGES), or CARD_STAGES.length once it is saved. */
export type CardStage = 0 | 1 | 2 | 3;

/**
 * Which of CARD_STAGES a card is on, from the capture's real steps: "Sending" while it is on its way to the server (or
 * kept in the outbox), "Understanding" while it is heard and worked out and no app is decided yet (transcribing,
 * understanding, and a held entry's closest table, `filing`, and its reading there), "Saving" once the app is decided
 * (`routed`, then `extracting` and `saving`, "Saving to To-do"), and past the last checkpoint only once it is saved. A card that ended
 * without a save stays where it stopped.
 */
export function cardStage(card: Pick<CaptureCard, "state" | "stage"> & { stageDetail?: StageDetail | null }): CardStage {
  if (card.state === "filed") return 3;
  if (card.state === "sending") return 0;
  switch (card.stage) {
    case "routed":
    case "saving":
      return 2;
    case "extracting": {
      // Reading a held entry's closest table (filed there, no app decided: no app slug or table id on the step) is still
      // understanding it: words that fit no app never show "Saving" before "Where should this go?" (v99).
      const d = card.stageDetail;
      return d && !d.appSlug && !d.collectionId ? 1 : 2;
    }
    default:
      return 1;
  }
}

/**
 * A card that ended without a save, as its Notifications row has it: the row's state, and its words. `refused`: it meant
 * a change the mic did not make (an older capture's EDIT_REFUSED, a change it could not make, CHANGE_REFUSED, or one to
 * a locked number, CHANGE_LOCKED); the card says so in full, with a warning.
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
  const capture = card.result?.capture;
  switch (capture ? captureOutcome(capture) : null) {
    case "edit_refused":
      return { state: "refused", text: EDIT_REFUSED };
    case "change_refused": {
      const reason = (capture!.decision as { changeRefused?: { reason?: ChangeRefusal } }).changeRefused?.reason;
      return { state: "refused", text: (reason && CHANGE_REFUSED[reason]) || capture!.error || NOTIFICATION_STATUS.unchanged };
    }
    case "change_locked":
      return { state: "refused", text: CHANGE_LOCKED };
    case "no_place":
      // Not a failure: it waits on the person, who is asked where it goes ("Where should this go?").
      return { state: "needs", text: NOTIFICATION_STATUS.noPlace };
  }
  return { state: "failed", text: NOTIFICATION_STATUS.failed };
}
