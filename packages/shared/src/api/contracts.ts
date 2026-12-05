// Request and response schemas of every web API route the apps use (01-BACKEND-CONTRACT §4.1 and §4.2), with their
// Static types. `response` is the success body; any failure is `ApiError` (./errors) or one of the validation shapes.
// Objects allow extra properties: routes may add fields (§4.2 #9 is additive), never remove them. Timestamps are ISO
// strings on the wire; local days are YYYY-MM-DD.
/* eslint-disable @typescript-eslint/no-redeclare -- a TypeBox schema and its Static type share a name */
import { Type, type Static, type TProperties, type TSchema } from "@sinclair/typebox";

import { MIN_DESIGN_REQUEST_CHARS } from "../ai/prompt-limits";
import { APP_VIEWS } from "../app/views";
import {
  APP_COLORS,
  CAPTURE_STAGES,
  CAPTURE_STATUSES,
  FIELD_TYPES,
  POSTING_KINDS,
  TEMPLATE_CATEGORIES,
  TEMPLATE_STATUSES,
  USER_ROLES,
  WRITE_POLICIES,
} from "../domain/enums";
import { RecordsFailure } from "./errors";

const literals = <T extends string>(values: readonly T[]) => Type.Union(values.map((v) => Type.Literal(v)));

export const ISO_PATTERN = "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$";
export const UUID_PATTERN = "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$";
const Iso = Type.String({ pattern: ISO_PATTERN });
const Day = Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" });
const Uuid = Type.String({ pattern: UUID_PATTERN });
const Json = Type.Record(Type.String(), Type.Unknown());
const Nullable = <T extends TSchema>(t: T) => Type.Union([t, Type.Null()]);
const Ok = Type.Object({ ok: Type.Literal(true) });
/** No body: a request without one, or a 204. */
const None = Type.Null();

/** `x-client` on requests from the Expo app (§4.2 #11); anything else counts as web. */
export const CLIENT_HEADER = "x-client";
export const CLIENT_KINDS = ["web", "ios", "android"] as const;
export type ClientKind = (typeof CLIENT_KINDS)[number];

/**
 * `x-capture-version` on a capture upload (POST /api/capture): what of a capture's endings the build handles, as a
 * version, the way `x-catalogue` names the blocks it draws. A request without it (the web dock, a phone build from
 * before, an AI client) is 0.
 *  - 1 (round 76; founder, 1 Dec): it shows a spoken change the dock mic heard, with Undo, so the server makes it.
 *    Below it the mic only adds: a change is refused in words and nothing is written (EDIT_REFUSED).
 */
export const CAPTURE_VERSION_HEADER = "x-capture-version";
/** The capture version this build handles: sent as CAPTURE_VERSION_HEADER on every capture upload. */
export const CAPTURE_VERSION = 1;
/** The capture version from which the dock mic's change is made rather than refused. */
export const CHANGES_SINCE = 1;

/** The capture version a request says it handles: a whole number in CAPTURE_VERSION_HEADER, else 0. */
export function captureVersionOf(headers: { get(name: string): string | null }): number {
  const raw = headers.get(CAPTURE_VERSION_HEADER)?.trim() ?? "";
  return /^\d{1,4}$/.test(raw) ? Number(raw) : 0;
}

// ---- shared shapes (domain/dto.ts as schemas) ----------------------------------------------------------------------

export const Field = Type.Object({
  id: Type.String(),
  key: Type.String(),
  label: Type.String(),
  type: literals(FIELD_TYPES),
  options: Json,
  required: Type.Boolean(),
  description: Type.String(),
  position: Type.Number(),
});
export const App = Type.Object({
  id: Type.String(),
  slug: Type.String(),
  name: Type.String(),
  description: Type.String(),
  color: Nullable(literals(APP_COLORS)),
  themed: Type.Boolean(),
  icon: Nullable(Type.String()),
  iconColor: Nullable(Type.String()),
  /** The template it was made from and the spec's revision then ("Made from Expenses template"). Null on older apps. */
  templateSlug: Type.Optional(Nullable(Type.String())),
  templateRevision: Type.Optional(Nullable(Type.Number())),
  /** What it keeps of its template, frozen at adoption: `engine`, `setup`, `change`, `layout`, each table's `data`. */
  config: Type.Optional(Nullable(Json)),
  createdAt: Iso,
});
export const Collection = Type.Object({
  id: Type.String(),
  appId: Type.String(),
  key: Type.String(),
  label: Type.String(),
  description: Type.String(),
  dateFieldKey: Nullable(Type.String()),
  position: Type.Number(),
  recordCount: Type.Optional(Type.Number()),
  writePolicy: Type.Optional(literals(WRITE_POLICIES)),
  schemaLocked: Type.Optional(Type.Boolean()),
  signedFieldKey: Type.Optional(Nullable(Type.String())),
  createdAt: Iso,
  fields: Type.Array(Field),
});
export const Component = Type.Object({
  id: Type.String(),
  type: Type.String(),
  version: Type.Number(),
  title: Type.String(),
  config: Json,
  position: Type.Number(),
  valid: Type.Optional(Type.Boolean()),
  errors: Type.Optional(Type.Array(Type.String())),
});
export const Capture = Type.Object({
  id: Type.String(),
  kind: Type.String(),
  transcript: Type.String(),
  status: literals(CAPTURE_STATUSES),
  stage: Nullable(literals([...CAPTURE_STAGES, "deciding"])),
  collectionId: Nullable(Type.String()),
  recordIds: Type.Array(Type.String()),
  error: Nullable(Type.String()),
  appId: Nullable(Type.String()),
  /** Where its recording is stored; set for a voice capture whose audio GET /api/captures/[id]/audio can play. */
  mediaKey: Type.Optional(Nullable(Type.String())),
  updatedAt: Iso,
  recordedAt: Type.Optional(Nullable(Iso)),
  createdAt: Iso,
});
/** GET /api/captures/[id], each SSE `data:` of its events stream, POST discard aside. */
export const CaptureView = Type.Object({
  capture: Capture,
  stage: Type.Optional(Nullable(Type.String())),
  stageDetail: Type.Optional(Nullable(Json)),
  collection: Type.Optional(Json),
  suggestionFields: Type.Optional(Type.Record(Type.String(), Type.Array(Field))),
  places: Type.Optional(Type.Array(Json)),
  transcript: Type.Optional(Nullable(Type.String())),
  /**
   * How it ended past its status (capture/held-reason.ts captureOutcome): `changed`, `change_locked`, `change_refused`,
   * `no_place`, or an older capture's `edit_refused`.
   */
  outcome: Type.Optional(Nullable(Type.String())),
  /** The entry a spoken change made or proposed, with its values before and after (held-reason.ts ChangedEntry). */
  changed: Type.Optional(Nullable(Json)),
});
const TableRow = Type.Object({
  id: Type.String(),
  seq: Type.Number(),
  data: Json,
  source: Type.String(),
  createdAt: Type.Optional(Type.String()),
  updatedAt: Type.Optional(Type.String()),
});
export const TablePage = Type.Object({
  rows: Type.Array(TableRow),
  nextCursor: Nullable(Type.String()),
  /** A first page narrowed by a search, `f` or `period`: how many rows match in all. */
  matched: Type.Optional(Type.Integer({ minimum: 0 })),
});
/** One row of an Upcoming card (records/component-data.ts UpcomingRow). */
const UpcomingRowBody = Type.Object({
  id: Type.String(),
  title: Type.Unknown(),
  date: Day,
  time: Nullable(Type.String()),
  status: Nullable(Type.String()),
  overdue: Type.Boolean(),
  total: Type.Number(),
});
/**
 * GET /api/components/[id]/upcoming?after=<entry id>: an Upcoming card's open entries in its own order (soonest due
 * first), a page at a time after the entry given; `nextCursor` is the last row's id, or null at the end.
 */
export const UpcomingPage = Type.Object({
  rows: Type.Array(UpcomingRowBody),
  nextCursor: Nullable(Type.String()),
});
export const AfterQuery = Type.Object({ after: Type.Optional(Type.String()) });
export const PageFilter = Type.Object({
  collectionId: Type.String(),
  collection: Type.String(),
  field: Type.String(),
  kind: literals(["select", "boolean"]),
  values: Type.Array(Type.String()),
});
export const ComponentDataResult = Type.Union([
  Type.Object({ ok: Type.Literal(true), data: Type.Unknown() }),
  Type.Object({ ok: Type.Literal(false), error: Type.String() }),
]);
export const Template = Type.Object({
  slug: Type.String(),
  name: Type.String(),
  description: Type.String(),
  goodFor: Type.String(),
  /** One person's use of it, told on its page (templates/describe.ts templateCopy); empty bar the featured three. */
  story: Type.String(),
  /** Things to say to it, as said ("Squat 3x8 at 80"): its page's "Say it like this"; none hides the section. */
  examples: Type.Array(Type.String()),
  category: literals(TEMPLATE_CATEGORIES),
  starter: Type.Boolean(),
  color: Nullable(literals(APP_COLORS)),
  icon: Nullable(Type.String()),
  iconColor: Nullable(Type.String()),
  authorName: Type.String(),
  isDefault: Type.Boolean(),
  isMine: Type.Boolean(),
  status: literals(TEMPLATE_STATUSES),
  adoptCount: Type.Number(),
  /** How many tables and components the spec holds. */
  collections: Type.Number(),
  components: Type.Number(),
  componentTypes: Type.Array(Type.String()),
  createdAt: Iso,
  updatedAt: Iso,
  publishedAt: Nullable(Iso),
  spec: Type.Optional(Json),
});
export const QuotaUsage = Type.Object({
  quota: literals(["build", "ingest"]),
  label: Type.String(),
  used: Type.Number(),
  limit: Type.Number(),
  resetsAt: Iso,
});

// ---- requests and responses, per route ------------------------------------------------------------------------------

export const AuthRequest = Type.Union([Json, None]);
export const AuthResponse = Type.Union([Json, None]);
export const PassRequest = Type.Object({ code: Type.String() });
export const PassResponse = Type.Object({ ok: Type.Literal(true), next: Type.String() });
export const WaitlistRequest = Type.Object({ email: Type.String(), source: Type.Optional(Type.String()) });
export const WaitlistResponse = Type.Object({ ok: Type.Literal(true), alreadyJoined: Type.Boolean() });
export const ActivityRequest = Type.Object({ seconds: Type.Number() });
export const AppPatchRequest = Type.Object({
  name: Type.Optional(Type.String({ minLength: 1, maxLength: 30 })),
  icon: Type.Optional(Type.String()),
  iconColor: Type.Optional(Type.String()),
  color: Type.Optional(Nullable(literals(APP_COLORS))),
  themed: Type.Optional(Type.Boolean()),
});
export const AppDeleteRequest = Type.Object({ name: Type.String() });
/** §4.2 #10: the route's own check (a list of 1-200 component ids), message "ids must be a list of component ids". */
export const ComponentOrderRequest = Type.Object({ ids: Type.Array(Uuid, { minItems: 1, maxItems: 200 }) });
export const DesignViewRequest = Type.Object({ request: Type.String({ minLength: MIN_DESIGN_REQUEST_CHARS }) });
export const DesignViewResponse = Type.Object({
  kind: Type.Literal("blocks"),
  title: Type.String(),
  config: Json,
  preview: Json,
  example: Type.Boolean(),
  collection: Json,
});
export const SaveViewRequest = Type.Object({ title: Type.String(), config: Json });
export const SaveViewResponse = Type.Object({ id: Type.String() });
export const BuildRequest = Type.Object({
  id: Uuid,
  message: Json,
  model: Type.Optional(Type.String()),
  template: Type.Optional(Type.String()),
});
/** One chunk of the AI SDK UI message stream. */
export const BuildChunk = Type.Object({ type: Type.String() });
/**
 * JSON `{text, appId?, key?, recordedAt?}`, or multipart `audio` + `appId` + `key` + `recordedAt` (sent as FormData, not
 * checked here). `recordedAt`: when the entry was made (ISO 8601, outbox-core recordedAt); the capture is dated from it.
 */
export const CaptureRequest = Type.Object({
  text: Type.String({ maxLength: 2000 }),
  appId: Type.Optional(Type.String()),
  /** The entry this capture changes (a preview's "Edit by voice"): its values change, nothing is added. */
  recordId: Type.Optional(Type.String()),
  key: Type.Optional(Type.String({ pattern: "^[A-Za-z0-9_-]{8,64}$" })),
  recordedAt: Type.Optional(Type.String()),
});
export const CaptureAccepted = Type.Object({
  captureId: Type.String(),
  status: Type.String(),
  duplicate: Type.Boolean(),
});
export const CapturesQuery = Type.Object({ cursor: Type.Optional(Type.String()), app: Type.Optional(Type.String()) });
const CaptureLogRow = Type.Intersect([
  Capture,
  Type.Object({
    appName: Nullable(Type.String()),
    appSlug: Nullable(Type.String()),
    appIcon: Nullable(Type.String()),
    appIconColor: Nullable(Type.String()),
    collectionLabel: Nullable(Type.String()),
    /** Why a held entry is held, and its values: a Notifications row reads them for its words (logs/notification.ts). */
    decision: Type.Optional(Json),
    entries: Type.Optional(Type.Array(Json)),
  }),
]);
export const CaptureLogPage = Type.Object({
  rows: Type.Array(CaptureLogRow),
  nextCursor: Nullable(Type.String()),
  now: Type.Optional(Iso),
  /**
   * On the whole log's first page (no cursor, no app): how many captures are Unsaved, waiting on the person
   * (needs_confirmation, any reason). The Expo app's red dot on Notifications reads it.
   */
  unsaved: Type.Optional(Type.Integer({ minimum: 0 })),
});
/**
 * A line the money engine posted (`notices`): a row or top-up the app added, a change Claude made, or a payday it held.
 * `text` is the line as noticeText (logs/notification.ts) words it. A row's and a top-up's `what`, `amount` (whole sen)
 * and `date` are the live row's, so a moved row's line follows the move. `shownAt` is where it sits in the list.
 */
export const NoticeRow = Type.Object({
  type: Type.Literal("notice"),
  id: Type.String(),
  kind: Type.String(),
  appId: Type.String(),
  appName: Type.String(),
  appSlug: Type.String(),
  appIcon: Nullable(Type.String()),
  appIconColor: Nullable(Type.String()),
  recordId: Nullable(Type.String()),
  what: Nullable(Type.String()),
  amount: Nullable(Type.Integer()),
  reason: Nullable(Type.String()),
  date: Nullable(Day),
  shownAt: Iso,
  text: Type.String(),
});
/** One row of Notifications: a capture, as the capture log has it, or one of the money engine's lines. */
export const NotificationRow = Type.Union([
  Type.Intersect([CaptureLogRow, Type.Object({ type: Type.Literal("capture") })]),
  NoticeRow,
]);
export const NotificationsQuery = Type.Object({ cursor: Type.Optional(Type.String()) });
/** GET /api/notifications: captures and the money engine's lines in one list, newest first. `unsaved` as CaptureLogPage has it. */
export const NotificationsPage = Type.Object({
  rows: Type.Array(NotificationRow),
  nextCursor: Nullable(Type.String()),
  now: Type.Optional(Iso),
  unsaved: Type.Optional(Type.Integer({ minimum: 0 })),
});
/**
 * One line of Home's list (GET /api/home/now): what a notification rule holds now (notify/evaluate.ts, DueEntry).
 * `kind` is the rule's `when` (overdue, today, tomorrow) or "crossed" for a threshold, and `late` draws `when` in red.
 * `recordId` is the row it's about, none for a threshold, and `collectionId` the table it's in (none for a commitment
 * or a threshold); ticking `doneField` on that row takes the line off.
 */
export const DueNowEntry = Type.Object({
  id: Type.String(),
  appSlug: Type.String(),
  appName: Type.String(),
  /** What stands for the app on the row's white tile (its rules' `emoji`). */
  emoji: Type.String(),
  rule: Type.String(),
  kind: Type.String(),
  when: Type.String(),
  late: Type.Boolean(),
  subject: Type.String(),
  detail: Type.String(),
  recordId: Nullable(Type.String()),
  collectionId: Nullable(Type.String()),
  doneField: Nullable(Type.String()),
});
/**
 * An app on Home's apps page, in the order GET /api/apps keeps them: its figure, caption and pill as its template's
 * `layout.home.card` words them, or null for an app whose template gives it none.
 */
export const HomeAppCard = Type.Object({
  appSlug: Type.String(),
  appName: Type.String(),
  templateSlug: Nullable(Type.String()),
  figure: Nullable(Type.String()),
  caption: Nullable(Type.String()),
  pill: Nullable(Type.String()),
});
/** GET /api/home/now: Home's apps page, what's due now across the apps (overdue first) and each app's card. `day` is the server's. */
export const HomeNowResponse = Type.Object({
  day: Day,
  entries: Type.Array(DueNowEntry),
  cards: Type.Array(HomeAppCard),
});
/** §4.2 #10: `action` checked by this schema, message "Unknown action.". */
/** Where the device is, as POST /api/captures/:id { action: "locate" } sends it; `label` is the phone's own reverse geocode. */
export const DevicePositionBody = Type.Object({
  lat: Type.Number({ minimum: -90, maximum: 90 }),
  lng: Type.Number({ minimum: -180, maximum: 180 }),
  accuracy: Type.Optional(Type.Number({ minimum: 0 })),
  label: Type.Optional(Type.Union([Type.String({ maxLength: 300 }), Type.Null()])),
});
export const CaptureActionRequest = Type.Union([
  Type.Object({
    action: Type.Literal("confirm"),
    entries: Type.Optional(Type.Array(Json)),
    collectionId: Type.Optional(Type.String()),
    /** The person set, changed or cleared a place in the entry: the device's position is not attached after the save. */
    placeSet: Type.Optional(Type.Boolean()),
  }),
  Type.Object({ action: Type.Literal("discard") }),
  // A saved or held capture's table has a location field: the device's position where it was made (../location.ts).
  Type.Object({ action: Type.Literal("locate"), location: DevicePositionBody }),
]);
export const CaptureActionResponse = Type.Union([
  // "locate": how many entries got a place (0 when the table has no location field or every entry had one).
  Type.Object({ ok: Type.Literal(true), located: Type.Integer({ minimum: 0 }) }),
  Ok,
  Type.Object({
    ok: Type.Literal(true),
    recordIds: Type.Array(Type.String()),
    collectionId: Type.String(),
    entries: Type.Array(Json),
    fields: Type.Array(Field),
  }),
  RecordsFailure,
]);
export const Audio = Type.Uint8Array();
export const RecordRequest = Type.Object({ collectionId: Type.String(), data: Json });
export const RecordResponse = Type.Union([Type.Object({ ok: Type.Literal(true), id: Type.String() }), RecordsFailure]);
/** GET /api/records/[id]: one entry as a table's rows read gives it, and its table (404 when it isn't the caller's). */
export const RecordRowResponse = Type.Object({ collectionId: Type.String(), row: TableRow });
/**
 * PATCH /api/records/[id]: some of an entry's values (keys of its table's fields; the rest are dropped), merged over
 * the ones it holds and checked again against the table's fields as a whole. A null clears a value. `intent` "tick"
 * marks a done or status quick-set from a card or row, so a capture's admin metrics don't count it as a correction.
 * `collectionId` moves the entry to another open table of its app, as a to-do moves from Work to Personal: the values
 * are then the new table's, with its add form's defaults for what it leaves empty (records/move.ts).
 */
export const RecordPatchRequest = Type.Object({
  data: Json,
  intent: Type.Optional(Type.Literal("tick")),
  collectionId: Type.Optional(Uuid),
});
export const RestoreRequest = Type.Object({ batchId: Uuid });
export const RestoreResponse = Type.Object({ restored: Type.Number() });
export const CursorQuery = Type.Object({ cursor: Type.Optional(Type.String()) });
/**
 * `order: "added"`: newest added first, as Home's Recently added reads a list, in place of Data's order; it overrides
 * `sort`. The web's Data page also sends `f` (`<field>:<value>`, repeatable, the page filters), `period` (this_month,
 * last_30_days or this_year, on the table's own date) and `sort` (`<field>:<asc|desc>`), in the format
 * src/lib/data-query.ts describes; one that doesn't resolve against the table's fields is dropped, never an error.
 */
export const RowsQuery = Type.Object({
  cursor: Type.Optional(Type.String()),
  q: Type.Optional(Type.String()),
  order: Type.Optional(Type.Literal("added")),
  f: Type.Optional(Type.Array(Type.String())),
  period: Type.Optional(Type.String()),
  sort: Type.Optional(Type.String()),
});
export const FilteredQuery = Type.Object({
  cursor: Type.Optional(Type.String()),
  f: Type.Optional(Type.Array(Type.String())),
});
/** The route's own check (a list of 1-500 entry ids), message "ids must be a list of entry ids". */
export const RecordsDeleteRequest = Type.Object({ ids: Type.Array(Uuid, { minItems: 1, maxItems: 500 }) });
export const RecordsDeleteResponse = Type.Object({ batchId: Type.String(), count: Type.Number() });
export const AddFieldRequest = Type.Object({
  label: Type.String(),
  type: Type.String(),
  choices: Type.Optional(Type.Array(Type.String())),
  unit: Type.Optional(Type.String()),
  currency: Type.Optional(Type.String()),
  description: Type.Optional(Type.String()),
});
export const AddFieldResponse = Type.Object({ ok: Type.Literal(true), field: Field });
/**
 * PATCH .../fields/[fieldId]: a column's context only (key, name and type never change), so any other key is refused.
 * Blank means "write it for me". At most 200 characters (FIELD_CONTEXT_MAX on the server).
 */
export const FieldContextRequest = Type.Object(
  { description: Type.String({ maxLength: 200 }) },
  { additionalProperties: false },
);
export const FieldContextResponse = Type.Object({ ok: Type.Literal(true), field: Field });
export const RemoveFieldResponse = Type.Object({
  ok: Type.Literal(true),
  key: Type.String(),
  removedComponents: Type.Array(Type.String()),
  clearedRecords: Type.Number(),
});
export const TemplatesQuery = Type.Object({ detail: Type.Optional(Type.Literal("1")) });
export const TemplatesResponse = Type.Object({ templates: Type.Array(Template), mine: Type.Array(Template) });
export const NewTemplateRequest = Type.Object({
  appSlug: Type.String(),
  name: Type.Optional(Type.String()),
  description: Type.Optional(Type.String()),
  goodFor: Type.Optional(Type.String()),
  category: Type.Optional(literals(TEMPLATE_CATEGORIES)),
});
export const SpecExport = Type.Object({ warnings: Type.Array(Type.String()), skipped: Type.Array(Type.String()) });
export const NewTemplateResponse = Type.Intersect([Type.Object({ template: Template }), SpecExport]);
export const TemplateResponse = Type.Object({
  template: Template,
  warnings: Type.Optional(Type.Array(Type.String())),
  /** The caller's app set up from this template, to open instead of setting it up again; null when they have none. */
  yours: Type.Optional(Nullable(Type.Object({ slug: Type.String(), name: Type.String() }))),
});
export const AdoptResponse = Type.Object({ slug: Type.String(), name: Type.String() });
/** A template's setup answers, by each step's `answer`, and the phone's key for this one setup (a retry sends it again). */
export const SetupRequest = Type.Object({
  answers: Json,
  clientKey: Type.String({ minLength: 8, maxLength: 64, pattern: "^[A-Za-z0-9_-]+$" }),
});
export const SetupResponse = AdoptResponse;
export const ModelsResponse = Type.Object({
  models: Type.Array(Type.String()),
  default: Nullable(Type.String()),
  quotas: Type.Array(
    Type.Object({ id: Type.String(), used: Type.Number(), left: Type.Number(), exhausted: Type.Boolean() }),
  ),
});
export const VoiceTokenRequest = Type.Object({ captureId: Type.Optional(Type.String()) });
export const VoiceTokenResponse = Type.Object({ url: Type.String(), token: Type.String(), room: Type.String() });

// §4.2 additions
export const MeResponse = Type.Object({
  signedIn: Type.Literal(true),
  admitted: Type.Boolean(),
  gate: Type.Boolean(),
  user: Type.Object({
    id: Type.String(),
    name: Type.String(),
    email: Type.String(),
    image: Nullable(Type.String()),
    role: literals(USER_ROLES),
  }),
  readOnly: Type.Boolean(),
  usage: Type.Array(QuotaUsage),
  aiConsentAt: Type.Optional(Nullable(Iso)),
  /** When the first-open tour was finished or skipped (round 93); absent from an older server. */
  tourSeenAt: Type.Optional(Nullable(Iso)),
  /** When the "Set up Expenses" popup was answered, Set up now or Later (round 93); absent from an older server. */
  expensesOfferedAt: Type.Optional(Nullable(Iso)),
});
export const DeleteUserRequest = Type.Object({ callbackURL: Type.Optional(Type.String()) });
export const AppsResponse = Type.Object({
  apps: Type.Array(Type.Intersect([App, Type.Object({ collections: Type.Array(Collection) })])),
});
export const AppBundleResponse = Type.Object({
  app: App,
  collections: Type.Array(Collection),
  components: Type.Array(Component),
  theme: Type.Object({
    name: Nullable(Type.String()),
    chart: Type.Array(Type.String()),
    tokens: Type.Record(Type.String(), Type.String()),
  }),
  views: Type.Array(literals(APP_VIEWS)),
  today: Day,
});
export const AppSpecResponse = Type.Intersect([Type.Object({ spec: Json }), SpecExport]);
export const DataQuery = Type.Object({
  f: Type.Optional(Type.Array(Type.String())),
  /** A `blocks` card's page by its key (GET /api/components/[id]/data). */
  page: Type.Optional(Type.String()),
  /** `home`: only Home's cards, each with its current page (GET /api/apps/[slug]/data). */
  surface: Type.Optional(Type.Literal("home")),
});
export const OverviewDataResponse = Type.Object({
  components: Type.Record(Type.String(), ComponentDataResult),
  today: Day,
  filters: Type.Array(PageFilter),
});
export const ComponentDataResponse = Type.Object({
  type: Type.String(),
  version: Type.Number(),
  data: Type.Unknown(),
  today: Day,
  filters: Type.Array(PageFilter),
});
export const CollectionSummaryResponse = Type.Object({
  total: Type.Number(),
  pending: Type.Array(Type.Object({ captureId: Type.String(), transcript: Type.String() })),
  /**
   * Today's entries by the table's date field, newest first, at most TODAY_ROWS (the latest entries when it has no
   * date field), and the day's total of its amount field over every entry of the day (null without a date or amount
   * field). One SQL read (todayEntries in src/lib/records.ts), so Home never sums a page of rows itself.
   */
  today: Type.Object({ rows: Type.Array(TableRow), sum: Nullable(Type.Number()) }),
});
export const ConversationsResponse = Type.Object({
  conversations: Type.Array(Type.Object({ id: Type.String(), title: Type.String(), updatedAt: Iso })),
});
export const ConversationResponse = Type.Object({
  id: Type.String(),
  title: Type.String(),
  templateSlug: Nullable(Type.String()),
  messages: Type.Array(Json),
});

// Settings → Connected AIs (docs/architecture/mcp.md): the AI apps a person connected and their recent tool calls. The
// MCP link is not in the body: a client builds it from the origin it talks to (mcpResourceUrl in mcp/scopes.ts).
export const Connection = Type.Object({
  clientId: Type.String(),
  /** The client's own name ("Claude Code", "ChatGPT"), else "An AI app". */
  name: Type.String(),
  /** The host that vouches for it (claude.ai, chatgpt.com), else the host its codes go to. */
  host: Nullable(Type.String()),
  /** What it may do, in the person's words (scopeWords in mcp/client-view.ts). */
  allows: Type.Array(Type.String()),
  connectedAt: Nullable(Iso),
  lastUsedAt: Nullable(Iso),
});
export const ConnectionActivity = Type.Object({
  id: Type.String(),
  clientName: Type.String(),
  tool: Type.String(),
  /** The tool in words (TOOL_WORDS in mcp/connected-ais.ts). */
  what: Type.String(),
  appSlug: Nullable(Type.String()),
  ok: Type.Boolean(),
  at: Iso,
});
export const ConnectionsResponse = Type.Object({
  connections: Type.Array(Connection),
  activity: Type.Array(ConnectionActivity),
});
export const DisconnectRequest = Type.Object({ clientId: Type.String({ minLength: 1, maxLength: 2048 }) });
export const DisconnectResponse = Type.Object({ disconnected: Type.Literal(true) });
export const ClearActivityResponse = Type.Object({ cleared: Type.Number() });

// The money engine (docs/architecture/template-foundation.md section 4): an app's facts, as the phone runs the same
// engine over them (packages/shared/src/money), and the commands that change them. Amounts are whole sen.
const Sen = Type.Integer();
const MonthDay = Type.Union([Type.Integer({ minimum: 1, maximum: 31 }), Type.Literal("last")]);
const Name = Type.String({ maxLength: 200 });
/**
 * A Plan row: its amount saved each pay month (revision 10), and a row from before it its stored share in percent too,
 * which a build from before revision 10 reads.
 */
const PlanRow = Type.Object({ id: Type.String(), from: Day, save: Type.Optional(Nullable(Sen)), keep: Type.Optional(Type.Number()) });
export const MoneyFacts = Type.Object({
  today: Day,
  state: Type.Object({
    firstStart: Day,
    setupOn: Day,
    paydays: Type.Array(
      Type.Object({
        from: Day,
        day: MonthDay,
        sourceId: Type.String(),
        after: Type.Optional(Day),
        anchors: Type.Array(Type.Object({ ref: Type.String(), was: Day })),
      }),
    ),
    moved: Type.Record(Type.String(), Day),
    // The currency setup picked (money/currency.ts); absent is ringgit
    currency: Type.Optional(Type.String({ maxLength: 8 })),
  }),
  sources: Type.Array(
    Type.Object({
      id: Type.String(),
      name: Type.String(),
      day: MonthDay,
      startsPayMonth: Type.Boolean(),
      steps: Type.Array(Type.Object({ from: Day, amount: Sen })),
      until: Nullable(Day),
      nextNatural: Nullable(Day),
    }),
  ),
  moneyIn: Type.Array(Type.Object({ id: Type.String(), what: Type.String(), amount: Nullable(Sen), date: Day })),
  spending: Type.Array(Type.Object({ date: Day, amount: Nullable(Sen) })),
  commitments: Type.Array(
    Type.Object({
      id: Type.String(),
      what: Type.String(),
      amount: Nullable(Sen),
      day: MonthDay,
      from: Day,
      until: Nullable(Day),
    }),
  ),
  plan: Type.Array(PlanRow),
  postings: Type.Array(
    Type.Object({
      recordId: Type.String(),
      sourceId: Type.String(),
      natural: Day,
      kind: literals(POSTING_KINDS),
      of: Nullable(Type.String()),
    }),
  ),
  trashed: Type.Object({
    commitments: Type.Array(
      Type.Object({
        id: Type.String(),
        what: Type.String(),
        amount: Nullable(Sen),
        day: MonthDay,
        from: Day,
        until: Nullable(Day),
      }),
    ),
    plan: Type.Array(PlanRow),
  }),
});
export const MoneyResponse = Type.Object({ facts: MoneyFacts });
const Commitment = Type.Object({ what: Name, amount: Sen, day: MonthDay });
const CommitmentEnd = Type.Object({ what: Name, until: Nullable(Day) });
const LockedTable = Type.Union([Type.Literal("commitments"), Type.Literal("plan")]);
const Closed = <T extends TProperties>(properties: T) => Type.Object(properties, { additionalProperties: false });
/** One command of `MoneyCommand` (packages/shared/src/money/commands.ts), closed so a misspelt key is refused. */
export const MoneyCommand = Type.Union([
  Closed({ kind: Type.Literal("newAmount"), sourceId: Uuid, from: Day, amount: Sen }),
  Closed({ kind: Type.Literal("newDay"), sourceId: Uuid, day: MonthDay }),
  Closed({ kind: Type.Literal("stopSource"), sourceId: Uuid, last: Day }),
  Closed({ kind: Type.Literal("removeSource"), sourceId: Uuid }),
  Closed({ kind: Type.Literal("addSource"), id: Uuid, name: Name, amount: Sen, day: MonthDay, from: Day }),
  Closed({
    kind: Type.Literal("changeCommitments"),
    from: Day,
    rows: Type.Array(Commitment, { maxItems: 100 }),
    removed: Type.Array(Name, { maxItems: 100 }),
    ends: Type.Array(CommitmentEnd, { maxItems: 100 }),
  }),
  Closed({ kind: Type.Literal("changeEnds"), ends: Type.Array(CommitmentEnd, { maxItems: 100 }) }),
  Closed({ kind: Type.Literal("changeSave"), from: Day, save: Sen }),
  Closed({
    kind: Type.Literal("fixCommitment"),
    id: Uuid,
    what: Name,
    amount: Nullable(Sen),
    day: MonthDay,
    from: Day,
    until: Nullable(Day),
  }),
  Closed({ kind: Type.Literal("fixPlan"), id: Uuid, save: Sen, from: Type.Optional(Day) }),
  Closed({ kind: Type.Literal("deleteRow"), table: LockedTable, id: Uuid }),
  Closed({ kind: Type.Literal("restoreRow"), table: LockedTable, id: Uuid }),
  Closed({ kind: Type.Literal("moveStart"), pm: Type.Integer({ minimum: 0 }), date: Day }),
  Closed({ kind: Type.Literal("differentAmount"), rowId: Uuid, got: Sen, what: Name }),
]);
export const NumbersRequest = Type.Object({ command: MoneyCommand });
export const NumbersResponse = Type.Object({
  ok: Type.Literal(true),
  /** False when the facts already said so: a repeated command writes nothing. */
  changed: Type.Boolean(),
  /** `deleteRow`: the months whose Kept recounts, as the screen says them. */
  recounts: Type.Optional(Type.Array(Type.String())),
  /** The rows it added, changed or brought back, which the phone tints until its next launch. Optional for older servers. */
  rows: Type.Optional(Type.Array(Type.String())),
});

export type CaptureViewBody = Static<typeof CaptureView>;
export type AuthRequest = Static<typeof AuthRequest>;
export type AuthResponse = Static<typeof AuthResponse>;
export type BuildChunk = Static<typeof BuildChunk>;
export type CapturesQuery = Static<typeof CapturesQuery>;
export type CursorQuery = Static<typeof CursorQuery>;
export type FilteredQuery = Static<typeof FilteredQuery>;
export type TemplatesQuery = Static<typeof TemplatesQuery>;
export type DataQuery = Static<typeof DataQuery>;
export type DeleteUserRequest = Static<typeof DeleteUserRequest>;
export type PassRequest = Static<typeof PassRequest>;
export type PassResponse = Static<typeof PassResponse>;
export type WaitlistRequest = Static<typeof WaitlistRequest>;
export type WaitlistResponse = Static<typeof WaitlistResponse>;
export type ActivityRequest = Static<typeof ActivityRequest>;
export type AppPatchRequest = Static<typeof AppPatchRequest>;
export type AppDeleteRequest = Static<typeof AppDeleteRequest>;
export type ComponentOrderRequest = Static<typeof ComponentOrderRequest>;
export type DesignViewRequest = Static<typeof DesignViewRequest>;
export type DesignViewResponse = Static<typeof DesignViewResponse>;
export type SaveViewRequest = Static<typeof SaveViewRequest>;
export type SaveViewResponse = Static<typeof SaveViewResponse>;
export type BuildRequest = Static<typeof BuildRequest>;
export type CaptureRequest = Static<typeof CaptureRequest>;
export type CaptureAccepted = Static<typeof CaptureAccepted>;
export type CaptureLogPage = Static<typeof CaptureLogPage>;
export type NoticeRow = Static<typeof NoticeRow>;
export type NotificationRow = Static<typeof NotificationRow>;
export type NotificationsQuery = Static<typeof NotificationsQuery>;
export type NotificationsPage = Static<typeof NotificationsPage>;
export type DueNowEntry = Static<typeof DueNowEntry>;
export type HomeAppCard = Static<typeof HomeAppCard>;
export type HomeNowResponse = Static<typeof HomeNowResponse>;
export type CaptureActionRequest = Static<typeof CaptureActionRequest>;
export type CaptureActionResponse = Static<typeof CaptureActionResponse>;
export type RecordRequest = Static<typeof RecordRequest>;
export type RecordResponse = Static<typeof RecordResponse>;
export type RestoreRequest = Static<typeof RestoreRequest>;
export type RestoreResponse = Static<typeof RestoreResponse>;
export type TablePageBody = Static<typeof TablePage>;
export type RecordsDeleteRequest = Static<typeof RecordsDeleteRequest>;
export type RecordsDeleteResponse = Static<typeof RecordsDeleteResponse>;
export type AddFieldRequest = Static<typeof AddFieldRequest>;
export type AddFieldResponse = Static<typeof AddFieldResponse>;
export type RemoveFieldResponse = Static<typeof RemoveFieldResponse>;
export type FieldContextRequest = Static<typeof FieldContextRequest>;
export type FieldContextResponse = Static<typeof FieldContextResponse>;
export type TemplatesResponse = Static<typeof TemplatesResponse>;
export type NewTemplateRequest = Static<typeof NewTemplateRequest>;
export type NewTemplateResponse = Static<typeof NewTemplateResponse>;
export type TemplateResponse = Static<typeof TemplateResponse>;
export type AdoptResponse = Static<typeof AdoptResponse>;
export type SetupRequest = Static<typeof SetupRequest>;
export type SetupResponse = Static<typeof SetupResponse>;
export type ModelsResponse = Static<typeof ModelsResponse>;
export type VoiceTokenRequest = Static<typeof VoiceTokenRequest>;
export type VoiceTokenResponse = Static<typeof VoiceTokenResponse>;
export type MeResponse = Static<typeof MeResponse>;
export type AppsResponse = Static<typeof AppsResponse>;
export type AppBundleResponse = Static<typeof AppBundleResponse>;
export type AppSpecResponse = Static<typeof AppSpecResponse>;
export type OverviewDataResponse = Static<typeof OverviewDataResponse>;
export type ComponentDataResponse = Static<typeof ComponentDataResponse>;
export type CollectionSummaryResponse = Static<typeof CollectionSummaryResponse>;
export type ConversationsResponse = Static<typeof ConversationsResponse>;
export type ConversationResponse = Static<typeof ConversationResponse>;
export type Connection = Static<typeof Connection>;
export type ConnectionActivity = Static<typeof ConnectionActivity>;
export type ConnectionsResponse = Static<typeof ConnectionsResponse>;
export type DisconnectRequest = Static<typeof DisconnectRequest>;
export type DisconnectResponse = Static<typeof DisconnectResponse>;
export type ClearActivityResponse = Static<typeof ClearActivityResponse>;
export type MoneyFacts = Static<typeof MoneyFacts>;
export type MoneyResponse = Static<typeof MoneyResponse>;
export type MoneyCommand = Static<typeof MoneyCommand>;
export type NumbersRequest = Static<typeof NumbersRequest>;
export type NumbersResponse = Static<typeof NumbersResponse>;

// ---- the table ------------------------------------------------------------------------------------------------------

export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
export type Contract = {
  method: Method;
  /** The Next route path, `[param]` segments as in src/app/api. */
  path: string;
  /** The body schema, or null for a request without one (GET, a bodiless POST/DELETE). */
  request: TSchema | null;
  /** Query parameters, when the route reads any. */
  query?: TSchema;
  /** The success body: JSON, one `data:` event of an SSE stream, one chunk of a UI message stream, or bytes. */
  response: TSchema;
  stream?: "sse" | "ui-message" | "bytes";
};

const c = <Q extends TSchema | null, R extends TSchema, S extends TSchema | undefined = undefined>(
  method: Method,
  path: string,
  request: Q,
  response: R,
  more: { query?: S; stream?: Contract["stream"] } = {},
) => ({ method, path, request, response, query: more.query as NoInfer<S>, stream: more.stream });

export const CONTRACTS = {
  // §4.1, used as they are
  authGet: c("GET", "/api/auth/[...all]", null, AuthResponse),
  authPost: c("POST", "/api/auth/[...all]", AuthRequest, AuthResponse),
  prereleasePass: c("POST", "/api/prerelease/pass", PassRequest, PassResponse),
  waitlist: c("POST", "/api/waitlist", WaitlistRequest, WaitlistResponse),
  activity: c("POST", "/api/activity", ActivityRequest, None),
  appPatch: c("PATCH", "/api/apps/[slug]", AppPatchRequest, Ok),
  appDelete: c("DELETE", "/api/apps/[slug]", AppDeleteRequest, Ok),
  componentOrder: c("PUT", "/api/apps/[slug]/components/order", ComponentOrderRequest, Ok),
  designView: c("POST", "/api/apps/[slug]/views/design", DesignViewRequest, DesignViewResponse),
  saveView: c("POST", "/api/apps/[slug]/views", SaveViewRequest, SaveViewResponse),
  build: c("POST", "/api/build", BuildRequest, BuildChunk, { stream: "ui-message" }),
  capture: c("POST", "/api/capture", CaptureRequest, CaptureAccepted),
  captureWarm: c("POST", "/api/capture/warm", null, None),
  captureGet: c("GET", "/api/captures/[id]", null, CaptureView),
  captureAction: c("POST", "/api/captures/[id]", CaptureActionRequest, CaptureActionResponse),
  captureEvents: c("GET", "/api/captures/[id]/events", null, CaptureView, { stream: "sse" }),
  captureAudio: c("GET", "/api/captures/[id]/audio", null, Audio, { stream: "bytes" }),
  captures: c("GET", "/api/captures", null, CaptureLogPage, { query: CapturesQuery }),
  notifications: c("GET", "/api/notifications", null, NotificationsPage, { query: NotificationsQuery }),
  records: c("POST", "/api/records", RecordRequest, RecordResponse),
  recordsRestore: c("POST", "/api/records/restore", RestoreRequest, RestoreResponse),
  recordGet: c("GET", "/api/records/[id]", null, RecordRowResponse),
  recordUpdate: c("PATCH", "/api/records/[id]", RecordPatchRequest, RecordResponse),
  collectionRows: c("GET", "/api/collections/[id]/rows", null, TablePage, { query: RowsQuery }),
  recordsDelete: c("POST", "/api/collections/[id]/records/delete", RecordsDeleteRequest, RecordsDeleteResponse),
  fieldAdd: c("POST", "/api/collections/[id]/fields", AddFieldRequest, AddFieldResponse),
  fieldRemove: c("DELETE", "/api/collections/[id]/fields/[fieldId]", null, RemoveFieldResponse),
  fieldContext: c("PATCH", "/api/collections/[id]/fields/[fieldId]", FieldContextRequest, FieldContextResponse),
  componentRows: c("GET", "/api/components/[id]/rows", null, TablePage, { query: FilteredQuery }),
  componentUpcoming: c("GET", "/api/components/[id]/upcoming", null, UpcomingPage, { query: AfterQuery }),
  componentDelete: c("DELETE", "/api/components/[id]", null, Ok),
  templates: c("GET", "/api/templates", null, TemplatesResponse, { query: TemplatesQuery }),
  templateCreate: c("POST", "/api/templates", NewTemplateRequest, NewTemplateResponse),
  template: c("GET", "/api/templates/[slug]", null, TemplateResponse),
  templateDelete: c("DELETE", "/api/templates/[slug]", null, Ok),
  templateAdopt: c("POST", "/api/templates/[slug]/adopt", null, AdoptResponse),
  templateSetup: c("POST", "/api/templates/[slug]/setup", SetupRequest, SetupResponse),
  templatePublish: c("POST", "/api/templates/[slug]/publish", null, TemplateResponse),
  templateUnpublish: c("POST", "/api/templates/[slug]/unpublish", null, TemplateResponse),
  models: c("GET", "/api/models", null, ModelsResponse),
  livekitToken: c("POST", "/api/livekit/token", VoiceTokenRequest, VoiceTokenResponse),
  // §4.2, added
  me: c("GET", "/api/me", null, MeResponse),
  meConsent: c("POST", "/api/me/consent", null, Ok),
  meTour: c("POST", "/api/me/tour", null, Ok),
  meExpensesOffer: c("POST", "/api/me/expenses-offer", null, Ok),
  deleteUser: c("POST", "/api/auth/delete-user", DeleteUserRequest, Json),
  apps: c("GET", "/api/apps", null, AppsResponse),
  app: c("GET", "/api/apps/[slug]", null, AppBundleResponse),
  appSpec: c("GET", "/api/apps/[slug]/spec", null, AppSpecResponse),
  appData: c("GET", "/api/apps/[slug]/data", null, OverviewDataResponse, { query: DataQuery }),
  componentData: c("GET", "/api/components/[id]/data", null, ComponentDataResponse, { query: DataQuery }),
  collectionSummary: c("GET", "/api/collections/[id]/summary", null, CollectionSummaryResponse),
  conversations: c("GET", "/api/conversations", null, ConversationsResponse),
  conversation: c("GET", "/api/conversations/[id]", null, ConversationResponse),
  // Settings → Connected AIs
  connections: c("GET", "/api/connections", null, ConnectionsResponse),
  connectionDisconnect: c("POST", "/api/connections/disconnect", DisconnectRequest, DisconnectResponse),
  connectionActivityClear: c("DELETE", "/api/connections/activity", null, ClearActivityResponse),
  // The money engine
  money: c("GET", "/api/apps/[slug]/money", null, MoneyResponse),
  numbers: c("POST", "/api/apps/[slug]/numbers", NumbersRequest, NumbersResponse),
  // Home's apps page: the notification rules' "due now", and each app's card
  homeNow: c("GET", "/api/home/now", null, HomeNowResponse),
} satisfies Record<string, Contract>;

export type ContractName = keyof typeof CONTRACTS;
// Read through each schema's `static` member (what Static<T> resolves to for a schema without parameters): going
// through Static<T> over the whole table exceeds the compiler's instantiation depth.
type StaticOf<T> = T extends TSchema ? T["static"] : undefined;
/** The success body of a route, by contract name. */
export type ResponseOf<K extends ContractName> = StaticOf<(typeof CONTRACTS)[K]["response"]>;
/** The body a route takes, by contract name; `undefined` for a route without one. */
export type RequestOf<K extends ContractName> = StaticOf<(typeof CONTRACTS)[K]["request"]>;
/** The query parameters a route reads, by contract name; `undefined` for a route that reads none. */
export type QueryOf<K extends ContractName> = StaticOf<(typeof CONTRACTS)[K]["query"]>;
