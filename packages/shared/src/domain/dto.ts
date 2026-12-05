// What the web API sends over the wire (JSON): the database rows of src/lib/db/schema.ts with every timestamp as an ISO
// string, plus the composed views the routes answer with. Both the web client and the Expo app read these; the server
// keeps its drizzle row types. Pure TS: no drizzle here.
import type {
  AppColor,
  CaptureStage,
  CaptureStageDetail,
  CaptureStatus,
  FieldOptions,
  FieldType,
  UserRole,
  WritePolicy,
} from "./enums";
import type { CaptureOutcome, ChangedEntry } from "../capture/held-reason";

/** An ISO 8601 timestamp, as JSON carries a Date. */
export type IsoString = string;

/** The part of a field the voice contracts and the record shape need (keys stable, labels cosmetic). */
export type FieldLike = { key: string; label: string; type: FieldType; options: FieldOptions };

/** A row of `fields` (no timestamps, so the same shape as the server's). */
export type FieldDTO = FieldLike & {
  id: string;
  tenantId: string;
  collectionId: string;
  required: boolean;
  description: string;
  position: number;
};

/** A row of `apps`. */
export type AppDTO = {
  id: string;
  tenantId: string;
  slug: string;
  name: string;
  description: string;
  prompt: string;
  color: AppColor | null;
  themed: boolean;
  icon: string | null;
  iconColor: string | null;
  createdAt: IsoString;
};

/** A row of `collections` with its fields (src/lib/apps.ts CollectionWithFields). */
export type CollectionDTO = {
  id: string;
  tenantId: string;
  appId: string;
  key: string;
  label: string;
  description: string;
  dateFieldKey: string | null;
  position: number;
  recordCount?: number;
  writePolicy?: WritePolicy;
  schemaLocked?: boolean;
  signedFieldKey?: string | null;
  createdAt: IsoString;
  fields: FieldDTO[];
};

/** A row of `components`, with what its config check found (src/lib/apps.ts AppBundle). */
export type ComponentDTO = {
  id: string;
  tenantId: string;
  appId: string;
  type: string;
  version: number;
  title: string;
  config: Record<string, unknown>;
  position: number;
  createdAt: IsoString;
  valid?: boolean;
  errors?: string[];
};

/** A row of `captures`. */
export type CaptureDTO = {
  id: string;
  tenantId: string;
  kind: string;
  mediaKey: string | null;
  transcript: string;
  decision: Record<string, unknown>;
  extraction: Record<string, unknown>;
  entries: Record<string, unknown>[];
  confidence: number;
  status: CaptureStatus;
  stage: CaptureStage | null;
  stageDetail: CaptureStageDetail | null;
  collectionId: string | null;
  recordIds: string[];
  error: string | null;
  timings: Record<string, number>;
  clientKey: string | null;
  appId: string | null;
  userId: string | null;
  /** When it was recorded, as the client said (null: older captures, the voice agent; createdAt stands in). */
  recordedAt?: IsoString | null;
  attempts: number;
  updatedAt: IsoString;
  createdAt: IsoString;
};

/** One row of Notifications (GET /api/captures): the capture and where it was filed. */
export type CaptureLogRowDTO = CaptureDTO & {
  appName: string | null;
  appSlug: string | null;
  /** The app's home-screen icon, so a log row can show where the entry went (appIconOf turns null into a derived one). */
  appIcon: string | null;
  appIconColor: string | null;
  collectionLabel: string | null;
};

/** An entry routed to a table and still being filled in (a "processing" capture at routed / extracting / saving). */
export type PendingEntry = { captureId: string; transcript: string };

/** A table a held capture can be saved into, with its app (src/lib/held-reason.ts). */
export type HeldPlaceOption = {
  collectionId: string;
  label: string;
  appId: string;
  appName: string;
  appSlug: string;
  appIcon: string | null;
  appIconColor: string | null;
};

/**
 * A capture job's step as GET /api/captures/:id reports it (captures.stage). The job writes each step as it STARTS:
 * transcribing → understanding → routed (a table won: the card counts it saved) or filing (held: the closest table) →
 * extracting → saving. "deciding" is the name an older job wrote; it is still read (as understanding).
 */
export type CaptureStep = CaptureStage | "deciding";
/**
 * What a step is working on (GET /api/captures/:id `stageDetail`): the table and app it is filing in or saving to; from
 * `routed` on also the app's slug (where the card flies) and the table's id.
 */
export type StageDetail = {
  table?: string | null;
  app?: string | null;
  appSlug?: string | null;
  collectionId?: string | null;
};

/** A capture as the dock and the Notifications entry card show it (GET /api/captures/:id, its events stream, POST confirm). */
export type CaptureResponse = {
  capture: CaptureDTO;
  /** The step a "processing" capture is on now (captures.stage), null before the first step and once it is final. */
  stage?: CaptureStep | null;
  /** What that step names (the table and app it is filing in or saving to), when it names one. */
  stageDetail?: StageDetail | null;
  collection?: {
    id: string;
    key: string;
    label: string;
    appSlug: string;
    appName: string;
    appIcon?: string | null;
    appIconColor?: string | null;
    fields: FieldDTO[];
  };
  /** For a held capture: collectionId -> fields of each suggested table (GET /api/captures/:id). */
  suggestionFields?: Record<string, FieldDTO[]>;
  /** For a held capture: every table of the person's apps, to save it into any of them. */
  places?: HeldPlaceOption[];
  /** What was heard, as soon as speech-to-text returned it (the typed text for a typed entry); null before. */
  transcript?: string | null;
  /** How it ended past its status, when that says more (held-reason.ts captureOutcome): `changed`, `no_place`, … */
  outcome?: CaptureOutcome | null;
  /** The entry a spoken change made (`changed`) or proposed (`change_locked`), its values before and after. */
  changed?: ChangedEntry | null;
};

/** One quota's use this week (src/lib/rate-limit-core.ts QuotaUsage). `limit` 0 means no quota. */
export type QuotaUsageDTO = {
  quota: "build" | "ingest";
  label: string;
  used: number;
  limit: number;
  resetsAt: IsoString;
};

/** GET /api/me: who is signed in and what they may do. */
export type MeDTO = {
  signedIn: true;
  /** Past the pre-release gate (or the gate is off). */
  admitted: boolean;
  /** Whether the pre-release gate is on. */
  gate: boolean;
  user: { id: string; name: string; email: string; image: string | null; role: UserRole };
  /** An admin viewing this account read-only. */
  readOnly: boolean;
  /** This week's quotas; empty when not admitted. */
  usage: QuotaUsageDTO[];
  aiConsentAt?: IsoString | null;
  /** When the phone's first-open tour was finished or skipped (round 93). */
  tourSeenAt?: IsoString | null;
  /** When the phone's "Set up Expenses" popup was answered, Set up now or Later (round 93). */
  expensesOfferedAt?: IsoString | null;
};
