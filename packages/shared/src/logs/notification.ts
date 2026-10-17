/**
 * How one Notifications row reads (web notifications/NotificationsFeed.tsx, the Expo app's features/logs/LogsFeed.tsx;
 * an app's Recordings view is the same list for that app alone, on both): the app the entry was filed into as its name
 * ("Unfiled" when there is none), and one quiet status beside it. Kept here so the web and the app never word or
 * classify an entry differently.
 *
 *  - filed: saved into an app. No mark: the app's name says where it went. Saved into an app since deleted, it says
 *    "Saved" under "Unfiled";
 *  - working: still being sorted, a small spinner (named once it is routed to an app);
 *  - needs: waiting on the person, a small dot. "Choose app" when it is not sure where the entry goes; "Add details"
 *    when the app is known and a detail is missing (heldReason), and only then is that app named;
 *  - failed: nothing in it became an entry, a muted mark and "Not saved". It was never filed, so it is "Unfiled" even
 *    with an app on the row (a table it was routed to before it failed): naming that app would say it went there;
 *  - discarded: the person chose not to save it, a muted mark and "Discarded", under "Unfiled" for the same reason.
 */
import { heldReason, type CaptureLike } from "../capture/held-reason";

export type NotificationState = "filed" | "working" | "needs" | "failed" | "discarded";

/** The parts of a log row the line reads. `decision` and `entries` tell a held entry's kind; without them it is "Choose app". */
export type NotificationSubject = {
  status: string;
  appName: string | null;
  collectionId: string | null;
  decision?: unknown;
  entries?: CaptureLike["entries"];
};

export type NotificationLine = {
  /** The row's name: the app it went into, or "Unfiled". */
  app: string;
  state: NotificationState;
  /** The words beside the mark; empty for an entry filed into an app it names. */
  status: string;
  /** The whole line for a screen reader: "Money", "Unfiled, Choose app". */
  label: string;
};

export const UNFILED = "Unfiled";

/** The status words by state, for the ones that do not depend on the entry. */
export const NOTIFICATION_STATUS = {
  working: "Working on it",
  choose: "Choose app",
  details: "Add details",
  failed: "Not saved",
  discarded: "Discarded",
  saved: "Saved",
} as const;

function line(app: string | null, state: NotificationState, status: string): NotificationLine {
  const name = app || UNFILED;
  return { app: name, state, status, label: status ? `${name}, ${status}` : name };
}

export function notificationOf(c: NotificationSubject): NotificationLine {
  switch (c.status) {
    case "saved":
    case "confirmed":
      return c.appName ? line(c.appName, "filed", "") : line(null, "filed", NOTIFICATION_STATUS.saved);
    case "processing":
      // Routed to a table and being filled in, it already names its app.
      return line(c.appName, "working", NOTIFICATION_STATUS.working);
    case "needs_confirmation": {
      const missing =
        c.decision !== undefined &&
        heldReason({ decision: c.decision, collectionId: c.collectionId, entries: c.entries }).kind === "missing";
      return missing && c.appName
        ? line(c.appName, "needs", NOTIFICATION_STATUS.details)
        : line(null, "needs", NOTIFICATION_STATUS.choose);
    }
    case "discarded":
      return line(null, "discarded", NOTIFICATION_STATUS.discarded);
    default:
      // "failed", or a status this client does not know yet: nothing was saved, so no app is named.
      return line(null, "failed", NOTIFICATION_STATUS.failed);
  }
}

/** What was heard or typed, in quotes; or what stands in for it while there is nothing. */
export function notificationTitle(c: { transcript: string | null; status: string }): string {
  if (c.transcript) return `“${c.transcript}”`;
  return c.status === "processing" ? "Listening back…" : "Nothing heard";
}
