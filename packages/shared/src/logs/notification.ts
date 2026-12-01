/**
 * How one Notifications row reads (web notifications/NotificationsFeed.tsx, the Expo app's features/logs/LogsFeed.tsx;
 * an app's Recordings view is the same list for that app alone, on both): the app the entry was saved into as its name
 * ("Unsaved" when there is none), and one quiet status beside it. Kept here so the web and the app never word or
 * classify an entry differently. The words are for anyone: no "filed", "held", "routed" or "capture".
 *
 *  - filed: saved into an app. No mark: the app's name says where it went. Saved into an app since deleted, it says
 *    "Saved" under "Unsaved";
 *  - working: still being worked on, a small spinner and "Saving…" (named once its app is known);
 *  - needs: waiting on the person, a small dot. "Choose where to save" when it is not sure where the entry goes; "Add
 *    details" when the app is known and a detail is missing (heldReason), and only then is that app named; "Check this"
 *    when nothing is missing and it asks a yes or no, before it counts twice (repeatsHold);
 *  - failed: nothing in it became an entry, a muted mark and "Couldn't save". It was never saved, so it is "Unsaved"
 *    even with an app on the row (a table it was headed for before it failed): naming that app would say it went there;
 *  - discarded: the person chose not to save it, a muted mark and "Discarded", under "Unsaved" for the same reason. A
 *    capture that meant to change something already saved reads the same way, "Nothing changed": the mic only adds.
 */
import { captureOutcome, changedEntry, heldReason, repeatsHold, type CaptureLike } from "../capture/held-reason";
import { senText } from "../money/currency";

export type NotificationState = "filed" | "working" | "needs" | "failed" | "discarded";

/**
 * The parts of a Notifications row the line reads. `decision` and `entries` tell what a waiting entry needs; without
 * them it is "Choose where to save".
 */
export type NotificationSubject = {
  status: string;
  appName: string | null;
  collectionId: string | null;
  decision?: unknown;
  entries?: CaptureLike["entries"];
};

export type NotificationLine = {
  /** The row's name: the app it went into, or "Unsaved". */
  app: string;
  state: NotificationState;
  /** The words beside the mark; empty for an entry filed into an app it names. */
  status: string;
  /** The whole line for a screen reader: "Money", "Unsaved, Choose where to save". */
  label: string;
};

export const UNSAVED = "Unsaved";

/**
 * The status words by state, for the ones that do not depend on the entry. They are also how the entry reads wherever
 * else it shows: its capture card once it ended without a save (unsavedOf in capture/capture-stage.ts), and, still on
 * its way (`working`), a row on Home's Today card and the muted row in its table.
 */
export const NOTIFICATION_STATUS = {
  working: "Saving…",
  choose: "Choose where to save",
  details: "Add details",
  check: "Check this",
  failed: "Couldn't save",
  discarded: "Discarded",
  saved: "Saved",
  /** A capture that meant to change something already saved, and changed nothing (EDIT_REFUSED, CHANGE_REFUSED, CHANGE_LOCKED). */
  unchanged: "Nothing changed",
  /** A capture that changed one entry's values (`decision.changed`). */
  changed: "Changed",
  /** A capture with words that fits none of the person's apps (`no_place`): the phone asked where it goes. */
  noPlace: "Fits no app",
} as const;

/**
 * What Notifications says when a read fails, all in one way ("Couldn't load …", as an entry "Couldn't save") and the
 * same on the web and in the Expo app: the list itself (`recordings` in an app's Recordings view, the same list for
 * that app alone), its next page, and an opened entry. The app shows it as a banner's title over the reason; the web
 * as one line, the reason after it. The web's list comes with its page, so only its next page and an entry can fail.
 */
export const NOTIFICATION_LOAD_FAILED = {
  list: "Couldn't load notifications",
  recordings: "Couldn't load recordings",
  more: "Couldn't load more",
  entry: "Couldn't load this entry",
} as const;

function line(app: string | null, state: NotificationState, status: string): NotificationLine {
  const name = app || UNSAVED;
  return { app: name, state, status, label: status ? `${name}, ${status}` : name };
}

export function notificationOf(c: NotificationSubject): NotificationLine {
  switch (c.status) {
    case "saved":
    case "confirmed":
      // A change names the app it changed (it keeps no table of its own: the capture added nothing).
      if (captureOutcome({ status: c.status, decision: c.decision }) === "changed") return line(c.appName || changedEntry({ decision: c.decision })?.app || null, "filed", NOTIFICATION_STATUS.changed);
      return c.appName ? line(c.appName, "filed", "") : line(null, "filed", NOTIFICATION_STATUS.saved);
    case "processing":
      // Once its app is known (it is being filled in there), it already names that app.
      return line(c.appName, "working", NOTIFICATION_STATUS.working);
    case "needs_confirmation": {
      const held = { decision: c.decision, collectionId: c.collectionId, entries: c.entries };
      const missing = c.decision !== undefined && heldReason(held).kind === "missing";
      if (!missing || !c.appName) return line(null, "needs", NOTIFICATION_STATUS.choose);
      return line(c.appName, "needs", repeatsHold(held) ? NOTIFICATION_STATUS.check : NOTIFICATION_STATUS.details);
    }
    case "discarded":
      return line(null, "discarded", NOTIFICATION_STATUS.discarded);
    case "failed":
      switch (captureOutcome({ status: c.status, decision: c.decision })) {
        // It meant a change, and nothing failed: nothing changed. Quiet, as a discard is.
        case "edit_refused":
        case "change_refused":
        case "change_locked":
          return line(null, "discarded", NOTIFICATION_STATUS.unchanged);
        // Words that fit no app: the person was asked where they go. Quiet too: nothing failed.
        case "no_place":
          return line(null, "discarded", NOTIFICATION_STATUS.noPlace);
      }
      return line(null, "failed", NOTIFICATION_STATUS.failed);
    default:
      // "failed", or a status this client does not know yet: nothing was saved, so no app is named.
      return line(null, "failed", NOTIFICATION_STATUS.failed);
  }
}

/** What was heard or typed, in quotes; or what stands in for it while there is nothing. */
export function notificationTitle(c: { transcript: string | null; status: string }): string {
  if (c.transcript) return `“${c.transcript}”`;
  return c.status === "processing" ? "Working out what you said…" : "Nothing heard";
}

/**
 * What a line the money engine posted says (`notices`, docs/architecture/template-foundation.md section 6). Amounts are
 * whole sen; a row's and a top-up's come from the live row, so an edit or a move shows. The app rows' lines are the
 * prototype's (poc.html's notifications screen): "RM 3,300 Salary added", "−RM 200 top-up added".
 */
export type NoticeSubject = {
  kind: string;
  what: string | null;
  amount?: number | null;
  /** `source_held`: why the row wasn't added, `table_full` or `audit_failed`. */
  reason?: string | null;
  /** `source_held` for `table_full`: the table that's full. */
  table?: string | null;
  /** `reminder` and `threshold`: the line as the app's rule worded it when it was stored ("4 due today"). */
  text?: string | null;
  /** The app's currency (its engine state's), which a row's amount is written in: ringgit when left out. */
  currency?: string | null;
};

/** An amount with its currency, whole when it is whole, else to the cent: "RM 3,300", "RM 3,300.50", "S$3,300". */
const amountText = (sen: number, currency?: string | null): string => senText(sen, { currency, style: "short" });

export function noticeText(n: NoticeSubject): string {
  const what = n.what || "A row";
  const amount = n.amount ?? 0;
  switch (n.kind) {
    case "row_added":
      return `${amountText(Math.abs(amount), n.currency)} ${what} added`;
    case "top_up_added":
      return `${amount < 0 ? "−" : ""}${amountText(Math.abs(amount), n.currency)} top-up added`;
    case "claude_changed":
      return `Claude changed ${what}`;
    case "source_held":
      return n.reason === "table_full" ? `${n.table || "The table"} is full. ${what} wasn't added.` : `${what} wasn't added. We'll try again.`;
    case "reminder":
    case "threshold":
      // A notification rule's line (docs/architecture/notifications.md): its words are the template's.
      return n.text || `${what} changed`;
    default:
      return `${what} changed`;
  }
}

/**
 * When something is due, as Home's list says it beside a notification rule's line (notify/evaluate.ts dueWhen): its time
 * ("8 pm") or "Today", "Tomorrow, 8 pm" or "Tomorrow"; an overdue one says its day ("13 Nov").
 */
export const DUE_WHEN_WORDS = { today: "Today", tomorrow: "Tomorrow" } as const;

/** What Home's list says when no rule holds anything (`poc.html` appsNotes). */
export const NOTHING_DUE = "Nothing due today.";
