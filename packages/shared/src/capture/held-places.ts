/**
 * The places a held capture's picker offers (web HeldConfirm.tsx and the Expo app's held sheet): the places it was
 * offered (heldPlaces) under their current names and icons, each with the entry built for it, and every other table of
 * the person's grouped by app for "Another app…". Also how a saved entry is named (rowName), the request bodies the
 * picker sends (POST /api/captures/:id, CaptureActionRequest) and what it says when one gets no answer (HELD_FAILED).
 */
import type { CaptureResponse, FieldLike, HeldPlaceOption } from "../domain/dto";
import { locationText } from "../location";
import { heldPlaces } from "./held-reason";

export type Rows = Record<string, unknown>[];

/** A place as the picker draws it: its current names and icon, and the entry built for it (when one was). */
export type PickPlace = {
  collectionId: string;
  appName: string;
  label: string;
  appSlug: string;
  appIcon: string | null;
  appIconColor: string | null;
  rows?: Rows;
};

/** An app of the person's with its tables, for "Another app…". */
export type PlaceApp = Pick<HeldPlaceOption, "appId" | "appName" | "appSlug" | "appIcon" | "appIconColor"> & {
  tables: PickPlace[];
};

/** Offered places with their current names; a table deleted since is not offered (when the list is known). */
export function offeredPlaces(result: CaptureResponse): PickPlace[] {
  const { capture } = result;
  const all = result.places;
  return heldPlaces(capture).flatMap((p) => {
    const now = all?.find((o) => o.collectionId === p.collectionId);
    if (all && !now) return [];
    const own = p.collectionId === capture.collectionId ? (capture.entries ?? undefined) : undefined;
    const base = now ?? {
      collectionId: p.collectionId,
      appName: p.appName,
      label: p.label,
      appSlug: "",
      appIcon: null,
      appIconColor: null,
    };
    return [
      {
        collectionId: base.collectionId,
        appName: base.appName || result.collection?.appName || "",
        label: base.label || result.collection?.label || "",
        appSlug: base.appSlug || result.collection?.appSlug || "",
        appIcon: base.appIcon,
        appIconColor: base.appIconColor,
        rows: p.entries?.length ? p.entries : own,
      },
    ];
  });
}

/** The columns of a table the capture knows: its own table's, or a suggested table's (none for any other). */
export function placeFields<F extends FieldLike>(
  result: { collection?: { id: string; fields: F[] }; suggestionFields?: Record<string, F[]> },
  collectionId: string,
): F[] {
  return collectionId === result.collection?.id
    ? result.collection.fields
    : (result.suggestionFields?.[collectionId] ?? []);
}

/** Tables grouped by app, apps in first-seen order. */
export function groupByApp(places: HeldPlaceOption[]): PlaceApp[] {
  const apps: PlaceApp[] = [];
  for (const p of places) {
    let app = apps.find((a) => a.appId === p.appId);
    if (!app) {
      app = {
        appId: p.appId,
        appName: p.appName,
        appSlug: p.appSlug,
        appIcon: p.appIcon,
        appIconColor: p.appIconColor,
        tables: [],
      };
      apps.push(app);
    }
    app.tables.push({
      collectionId: p.collectionId,
      appName: p.appName,
      label: p.label,
      appSlug: p.appSlug,
      appIcon: p.appIcon,
      appIconColor: p.appIconColor,
    });
  }
  return apps;
}

/**
 * Every other table of the person's, grouped by app, for "Another app…": one-table apps first (each drawn as one
 * choice under its own name), then the apps with several tables (each under its app's heading), so no one-table app
 * comes right after a heading and reads as another table of that app. First-seen order within each part.
 */
export function otherPlaces(result: CaptureResponse, offered: readonly PickPlace[]): PlaceApp[] {
  const apps = groupByApp((result.places ?? []).filter((p) => !offered.some((o) => o.collectionId === p.collectionId)));
  return [...apps.filter((a) => a.tables.length === 1), ...apps.filter((a) => a.tables.length > 1)];
}

/**
 * The held drawer's "Which app?" list (the Expo app): every app of the person's, the apps of the offered places first
 * (most likely first), then the rest in the order the server lists them. Each app holds all its tables, its offered
 * ones first and carrying the entry built for them. Before the person's places are known, the offered places alone.
 */
export function pickApps(result: CaptureResponse): PlaceApp[] {
  const offered = offeredPlaces(result);
  const all = result.places ?? [];
  const appOf = (p: PickPlace) => all.find((o) => o.collectionId === p.collectionId)?.appId || p.appSlug || p.appName;
  const apps: PlaceApp[] = [];
  const add = (appId: string, p: PickPlace) => {
    let app = apps.find((a) => a.appId === appId);
    if (!app) {
      app = {
        appId,
        appName: p.appName,
        appSlug: p.appSlug,
        appIcon: p.appIcon,
        appIconColor: p.appIconColor,
        tables: [],
      };
      apps.push(app);
    }
    if (!app.tables.some((t) => t.collectionId === p.collectionId)) app.tables.push(p);
  };
  for (const p of offered) add(appOf(p), p);
  for (const app of groupByApp(all)) for (const t of app.tables) add(app.appId, t);
  return apps;
}

/**
 * POST /api/captures/:id to save a held capture into a table, with the rows as edited (empty: the server builds them).
 * `placeSet`: the person set, changed or cleared a place here, so the device's position is never attached afterwards.
 */
export const confirmBody = (
  collectionId: string,
  entries: Rows = [],
  { placeSet = false }: { placeSet?: boolean } = {},
) => ({ action: "confirm", collectionId, entries, ...(placeSet ? { placeSet: true as const } : {}) }) as const;
/** POST /api/captures/:id to throw a held capture away. */
export const DISCARD_BODY = { action: "discard" } as const;

/**
 * What the picker says when a save or a discard fails and the server gave no reason of its own (no answer came back),
 * the same on the web and in the Expo app. A reason the server did give is shown as it is.
 */
export const HELD_FAILED = {
  confirm: "Couldn't save. Check your connection, then try again.",
  discard: "Couldn't discard. Check your connection, then try again.",
} as const;

/** A text column that holds free prose (a note, a description) rather than a name: the plan's NOTE_LIKE, by key. */
const NOTE_KEY = /(^|_)(note|notes|description|details?|remarks?|memo|comments?|body|journal|summary|reason|log)($|_)/i;

/**
 * What to call a saved row: its first filled text value that is a name (not a note), else its place (a run is "Taman
 * Tasik Titiwangsa", not its note "not bad"), else its first filled text, else its first filled value.
 */
export function rowName(fields: readonly Pick<FieldLike, "key" | "type">[], data: Record<string, unknown>): string {
  const filled = (f: Pick<FieldLike, "key" | "type">) =>
    f.type === "location" ? !!locationText(data[f.key]) : data[f.key] != null && data[f.key] !== "";
  const text = fields.filter((f) => f.type === "text" && filled(f));
  const pick =
    text.find((f) => !NOTE_KEY.test(f.key)) ??
    fields.find((f) => f.type === "location" && filled(f)) ??
    text[0] ??
    fields.find(filled);
  if (!pick) return "Entry";
  return pick.type === "location" ? locationText(data[pick.key]) : String(data[pick.key]);
}
