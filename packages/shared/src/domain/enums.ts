// The value sets the database columns hold (src/lib/db/schema.ts imports these back), shared so the Expo app and the
// web app name the same values. Pure TS: no drizzle here.

/** Colours a user can tag an app window with on the apps grid. */
export const APP_COLORS = ["red", "yellow", "green", "blue", "purple"] as const;
export type AppColor = (typeof APP_COLORS)[number];

/**
 * Supported field types. Adding a type is a code change in the registry
 * (validation + rendering), never a migration.
 */
export const FIELD_TYPES = ["text", "number", "currency", "date", "datetime", "boolean", "select", "location"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

/** Per-type options stored beside the field. */
export type FieldOptions = {
  /** select: the allowed values. `value` is stable, `label` is cosmetic. */
  choices?: { value: string; label: string; description?: string }[];
  /** number: display unit such as "kg", "km", "reps". */
  unit?: string;
  /** currency: ISO 4217 code such as "MYR". */
  currency?: string;
  /** date/datetime: prefill with now when the user leaves it blank. */
  defaultNow?: boolean;
  /**
   * text: a wall-clock time of day, 24-hour "HH:MM" (To-do's time, revision 11, round 93): any other text is refused at
   * save, so a time read from digits said as a code ("06:86") is never stored.
   */
  clock?: boolean;
};

/** Who may write a table's rows: "open" as any table, "locked" only through the app's own commands. */
export const WRITE_POLICIES = ["open", "locked"] as const;
export type WritePolicy = (typeof WRITE_POLICIES)[number];

/**
 * What ties a Money in row to the source it came from (`repeat_postings.kind`): the row the source added, a top-up
 * beside it, or a one-off a person put beside it, which isn't carried.
 */
export const POSTING_KINDS = ["repeat", "topup", "beside"] as const;
export type PostingKind = (typeof POSTING_KINDS)[number];

/**
 * A line posted to Notifications (`notices.kind`), written in the writer's transaction: the money engine's lines, and a
 * notification rule's (docs/architecture/notifications.md), a `reminder` (a due rule's, once a day) or a `threshold`
 * (once a period, when crossed).
 */
export const NOTICE_KINDS = ["row_added", "top_up_added", "claude_changed", "source_held", "reminder", "threshold"] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];

/**
 * "processing": accepted and stored (audio in S3), being worked on in the background (src/lib/ingest/jobs.ts); the
 * job moves it to saved / needs_confirmation / failed. A row stuck in it after a crash is picked up again on boot.
 * The column has no check constraint, so a new status needs no migration. Older rows may also hold "handed_off" (a
 * capture handed to the voice agent by the retired feat/voice-reply branch); no current code writes it, so it is not
 * listed here (the api Capture contract, which checks against this list, does not accept such a row).
 */
export const CAPTURE_STATUSES = [
  "processing",
  "saved",
  "needs_confirmation",
  "confirmed",
  "discarded",
  "failed",
] as const;
export type CaptureStatus = (typeof CAPTURE_STATUSES)[number];
/**
 * What a "processing" capture is doing now (captures.stage), written by the capture job when each step STARTS so the
 * capture card can show the real step. Null before the first step; a final status says the rest. The order
 * (src/lib/ingest/stages.ts): transcribing (speech-to-text, voice only) → understanding (the one Jev call: table and
 * labels together) → routed (a table won with confidence: the entry goes there whatever happens next, collection_id is
 * written, and the card bins it at once) or filing (held: the closest table, for the question) → extracting (only when
 * the LLM fills the entry in) → saving. "deciding" is what older jobs wrote (no check constraint: rows may hold it); the
 * view reads it as understanding.
 */
export const CAPTURE_STAGES = ["transcribing", "understanding", "filing", "routed", "extracting", "saving"] as const;
export type CaptureStage = (typeof CAPTURE_STAGES)[number];
/**
 * What the current step is working on (captures.stage_detail): the table and app an entry is filed in; from `routed`
 * on also the app's slug (where the card flies) and the table's id.
 */
export type CaptureStageDetail = { table?: string; app?: string; appSlug?: string; collectionId?: string };

/** What a user may do. "admin" adds the admin dashboard (users, usage, simulate account); set only by scripts/admin-grant.ts. */
export const USER_ROLES = ["user", "admin"] as const;
export type UserRole = (typeof USER_ROLES)[number];

/** A template is drafted by its author, then published for everyone (and can be taken back to draft). */
export const TEMPLATE_STATUSES = ["draft", "published"] as const;
export type TemplateStatus = (typeof TEMPLATE_STATUSES)[number];

/** What a template is for, picked by its author: the filter chips on /templates and /build. Labels in components/templates/links.ts. */
export const TEMPLATE_CATEGORIES = ["health", "money", "business", "travel", "habits", "other"] as const;
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];

/** The most a template's "Good for" line may hold (the publish dialog and POST /api/templates). */
export const TEMPLATE_GOOD_FOR_MAX = 160;
