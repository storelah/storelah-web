/**
 * The `location` field type: where an entry happened, as a readable place ("Taman Tasik Titiwangsa, Kuala Lumpur") and,
 * when the device gave them, its coordinates. Stored in a record as `{ label, lat?, lng?, accuracy? }`. Every surface
 * shows the label and links it to Google Maps (`mapsUrl`): the coordinates when there are some, else the label as a
 * search. Pure TS, shared by the web app, the capture pipeline and the Expo app.
 *
 * Where a location comes from:
 *  - the person said a place ("ran at KLCC Park"): the extraction fills the label, no coordinates;
 *  - the device (expo-location on the phone, navigator.geolocation on the web), attached after the capture was filed
 *    into a table that has a location field (`fillLocation`, POST /api/captures/:id { action: "locate" }). Only tables
 *    with a location field ever get one: a capture into any other table never asks for or sends the device's position.
 */

export type LocationValue = {
  /** The place in words. Always set: "3.17890, 101.70360" when nothing better is known. */
  label: string;
  lat?: number;
  lng?: number;
  /** Metres, as the device reported it. */
  accuracy?: number;
  /** The words are the person's own (said or typed), the coordinates the device's: copies drop only the coordinates. */
  said?: boolean;
};

/** A position from the device, with the place it reverse-geocoded to when it could (the phone only). */
export type DevicePosition = { lat: number; lng: number; accuracy?: number; label?: string | null };

/** The longest label stored (the record schema's maxLength). */
export const LOCATION_LABEL_MAX = 300;

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const num = (v: unknown): number | undefined => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return isNum(n) ? n : undefined;
};

/** Coordinates as text, five decimals (about a metre): "3.17890, 101.70360". */
export function coordsText(lat: number, lng: number): string {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

/**
 * Any stored or typed value as a location, or null: an object with a label and/or coordinates, or a plain string (a
 * place typed or said, and older values written as text). Coordinates out of range are dropped; a value with neither a
 * label nor coordinates is null.
 */
export function asLocation(value: unknown): LocationValue | null {
  if (value == null) return null;
  if (typeof value === "string") {
    const label = value.trim().slice(0, LOCATION_LABEL_MAX);
    return label ? { label } : null;
  }
  if (typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const lat = num(v.lat);
  const lng = num(v.lng);
  const hasCoords = lat !== undefined && lng !== undefined && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  const typed = typeof v.label === "string" ? v.label.trim().slice(0, LOCATION_LABEL_MAX) : "";
  const label = typed || (hasCoords ? coordsText(lat, lng) : "");
  if (!label) return null;
  const out: LocationValue = { label };
  if (hasCoords) {
    out.lat = lat;
    out.lng = lng;
    const accuracy = num(v.accuracy);
    if (accuracy !== undefined && accuracy >= 0) out.accuracy = Math.round(accuracy);
    if (v.said === true && typed) out.said = true;
  }
  return out;
}

/** The words a location reads as ("" when there is none). */
export function locationText(value: unknown): string {
  return asLocation(value)?.label ?? "";
}

/** One coordinate as a label may write it: "3.17890", "-101.7", "+3.1789", "3.1789° N". Bounded: no backtracking blowup. */
const COORD = String.raw`[+-]?\d{1,3}(?:\.\d+)?(?:\s*°)?(?:\s*[NSEW])?`;
/**
 * A label that is only a pair of coordinates, however written: "3.17890, 101.70360", "3.1789 101.7036",
 * "(3.1789; 101.7036)", "+3.1789,-101.7", "3.1789° N, 101.7036° E". Not a name with a number in it ("7-Eleven",
 * "1 Utama", "Jalan 2, Section 13"). Only ever tested on a label with its whitespace collapsed (`collapse`): on raw
 * text, runs of spaces between the optional parts would backtrack polynomially (a 300-character label could hang).
 */
const COORDS_ONLY = new RegExp(String.raw`^\(?\s*${COORD}\s*[,;]?\s*${COORD}\s*\)?$`, "i");
/** Whitespace runs as one space, trimmed: linear, and what every pattern here is tested on. */
const collapse = (s: string) => s.replace(/\s+/g, " ").trim();
/** Whether a label is only a pair of coordinates (COORDS_ONLY on the collapsed label). */
const coordsOnly = (label: string) => COORDS_ONLY.test(collapse(label));
/** An Open Location Code ("Plus Code", e.g. "5QG4+8R"): Android's geocoder names a spot it has no name for by one. */
const PLUS_CODE = /^[23456789CFGHJMPQRVWX]{2,8}\+[23456789CFGHJMPQRVWX]{0,3}$/i;
// No lookbehind (older Hermes builds): the character before the code is kept by the replacement ("$1").
const PLUS_CODE_TOKEN = /(^|[^\w+])[23456789CFGHJMPQRVWX]{2,8}\+[23456789CFGHJMPQRVWX]{0,3}(?![\w+])/gi;

/**
 * A place's words for a model or for speech: its label, or "" when the label is only coordinates (no geocoded or said
 * name: the web, or the phone's geocoder failing), so a prompt, the router or a spoken reply never carries where someone
 * was as numbers. The UI shows the label and the map link as they are (locationText, mapsUrl).
 */
export function placeWords(value: unknown): string {
  const loc = asLocation(value);
  if (!loc) return "";
  const label = collapse(loc.label);
  if (coordsOnly(label)) return "";
  if (hasCoords(loc) && label === coordsText(loc.lat, loc.lng)) return "";
  // A Plus Code is a spot about 14 m wide: as precise as coordinates, so it is taken out ("5QG4+8R, Kuala Lumpur" reads
  // "Kuala Lumpur"). Commas left empty are dropped by splitting, never by a backtracking pattern.
  const words = label
    .replace(PLUS_CODE_TOKEN, "$1")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .join(", ");
  return coordsOnly(words) ? "" : words;
}

/** Whether a location has coordinates. */
export function hasCoords(loc: LocationValue | null | undefined): loc is LocationValue & { lat: number; lng: number } {
  return !!loc && isNum(loc.lat) && isNum(loc.lng);
}

/**
 * The Google Maps link for a location: the coordinates when there are some, else the label as a search; null when
 * there is no location. https://developers.google.com/maps/documentation/urls/get-started#search-action
 */
export function mapsUrl(value: unknown): string | null {
  const loc = asLocation(value);
  if (!loc) return null;
  const query = hasCoords(loc) ? `${loc.lat},${loc.lng}` : loc.label;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/** Metres between two points (haversine). */
export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Words too common in place names to say two places are the same one. */
const COMMON = new Set([
  "the",
  "at",
  "in",
  "of",
  "and",
  "kat",
  "di",
  "dekat",
  "near",
  "jalan",
  "jln",
  "taman",
  "tmn",
  "park",
  "lake",
  "tasik",
  "kuala",
  "lumpur",
  "kl",
  "selangor",
  "malaysia",
  "city",
  "mall",
  "road",
  "street",
  "st",
  "centre",
  "center",
  "bandar",
  "wilayah",
  "persekutuan",
  "federal",
  "territory",
  "restaurant",
  "restoran",
  "cafe",
  "kedai",
]);
const words = (s: string) =>
  s
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 2 && !COMMON.has(w));

/**
 * Whether the place the person said and the place the device is at are probably the same, from their words alone (no
 * geocoding service): a distinctive word in common ("KLCC Park" and "KLCC, Kuala Lumpur"; "Titiwangsa" and "Taman
 * Tasik Titiwangsa"). Generic words (park, jalan, Kuala Lumpur) do not count.
 */
export function samePlace(said: string, device: string): boolean {
  const theirs = new Set(words(device));
  return words(said).some((w) => theirs.has(w));
}

/** The device position as a stored location: its reverse-geocoded place, else its coordinates as text. */
export function deviceLocation(pos: DevicePosition): LocationValue {
  return asLocation({ label: pos.label ?? "", lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy })!;
}

/**
 * One row's location values with the device's position attached, or null when nothing changes:
 *  - an empty location field gets the device's place and coordinates;
 *  - a place the person said (a label, no coordinates) keeps its words, and gets the coordinates only when the device's
 *    own place is the same one (`samePlace`); otherwise it stays without coordinates (a run logged at home afterwards
 *    must not point at home);
 *  - a location that already has coordinates is left alone.
 */
export function fillLocation(
  fields: readonly { key: string; type: string }[],
  row: Record<string, unknown>,
  pos: DevicePosition,
): Record<string, unknown> | null {
  let changed = false;
  const out = { ...row };
  for (const f of fields) {
    if (f.type !== "location") continue;
    const current = asLocation(row[f.key]);
    if (!current) {
      out[f.key] = deviceLocation(pos);
      changed = true;
    } else if (!hasCoords(current) && pos.label && samePlace(current.label, pos.label)) {
      out[f.key] = { ...deviceLocation(pos), label: current.label, said: true };
      changed = true;
    }
  }
  return changed ? out : null;
}

/**
 * How long after a capture was made the device's position still counts as where it was made: the client asks for it
 * only within this window (shouldLocate) and the server refuses a position for an older capture (src/lib/ingest/locate.ts).
 */
export const LOCATE_WINDOW_MS = 10 * 60_000;

/**
 * When a capture was made, in ms: its recording time when the client sent one (captures.recorded_at), else when the
 * server took it. Only for the LOCATE_WINDOW_MS check: an entry uploaded late from the outbox is never tagged with
 * where the device is by then.
 */
export function capturedAt(c: { recordedAt?: string | Date | null; createdAt: string | Date }): number {
  return new Date(c.recordedAt ?? c.createdAt).getTime();
}

/** Whether any of these fields is a location: only then is the device's position ever asked for. */
export const wantsLocation = (fields: readonly { type: string }[] | null | undefined): boolean =>
  !!fields?.some((f) => f.type === "location");

/**
 * Whether a saved capture should get the device's position: its table has a location field, some entry still lacks
 * coordinates there, and the capture was made recently enough (`maxAgeMs`, default 10 minutes) that where the device is
 * now is still where it was made. An entry sent from the outbox hours later is left without one.
 */
export function shouldLocate(
  fields: readonly { key: string; type: string }[] | null | undefined,
  entries: readonly Record<string, unknown>[],
  madeAt: number,
  now: number,
  maxAgeMs = LOCATE_WINDOW_MS,
): boolean {
  if (!wantsLocation(fields) || now - madeAt > maxAgeMs) return false;
  const keys = fields!.filter((f) => f.type === "location").map((f) => f.key);
  return entries.some((e) => keys.some((k) => !hasCoords(asLocation(e[k]))));
}

/**
 * The place a reverse geocoder named, as one line: the name of the place (when it is not just the street number), then
 * the district or city. Fields are expo-location's `LocationGeocodedAddress`; any may be null.
 */
export function placeLabel(a: {
  name?: string | null;
  street?: string | null;
  streetNumber?: string | null;
  district?: string | null;
  subregion?: string | null;
  city?: string | null;
  region?: string | null;
}): string | null {
  const clean = (s: string | null | undefined) => (s ?? "").trim();
  // Android names a spot it has no name for by its Plus Code ("5QG4+8R"): as precise as coordinates, so never a name.
  const name = PLUS_CODE.test(collapse(clean(a.name))) ? "" : clean(a.name);
  const street = clean(a.street);
  // iOS names an address by its number and street ("12 Jalan Ampang"): the street reads better on its own.
  // An address named by its number ("84", "84, Jalan Kuantan") reads better as the street alone.
  const numbered = !name || name === clean(a.streetNumber) || /^\d+[a-z]?(?:$|[,\s])/i.test(name);
  const first = numbered && street ? street : name || street;
  const area = [clean(a.district), clean(a.city), clean(a.subregion), clean(a.region)].find(
    (s) => s && s !== first && !first.includes(s),
  );
  const label = [first, area].filter(Boolean).join(", ");
  return label ? label.slice(0, LOCATION_LABEL_MAX) : null;
}

/**
 * A place input's text as the person types it, apart from the value it reports: the value is read back through
 * asLocation (trimmed), so showing it would eat a space typed between words ("KLCC" + " " + "P" = "KLCCP"). The draft
 * keeps the typed text and is re-seeded only when the value changes from elsewhere (a "Use current location", a reset).
 */
export type PlaceDraft = { text: string; stored: unknown };

/** A draft showing `value` as it is stored. */
export const placeDraft = (value: unknown): PlaceDraft => ({ text: placeInputText(value), stored: value });

/**
 * A place's words as an input shows them for editing: empty for a place with no name (its label only coordinates or a
 * Plus Code), so editing can never turn the coordinates into a typed place; the input says "Current location" instead.
 */
export function placeInputText(value: unknown): string {
  const loc = asLocation(value);
  if (!loc) return "";
  return hasCoords(loc) && !placeWords(loc) ? "" : loc.label;
}

/** A place set from the device with no name: an input shows "Current location" for it (placeInputText is ""). */
export const isUnnamedHere = (value: unknown): boolean => {
  const loc = asLocation(value);
  return !!loc && hasCoords(loc) && !placeWords(loc);
};

/** The draft after `text` was typed: the text as typed, reported as the value (null when empty). */
export const typePlace = (text: string): PlaceDraft => ({ text, stored: text === "" ? null : text });

/** The same draft while the value is the one it last reported, else a new one from the value. */
export function syncPlaceDraft(draft: PlaceDraft, value: unknown): PlaceDraft {
  return Object.is(draft.stored, value) ? draft : placeDraft(value);
}

/**
 * A row with every device place taken out, for the copies kept on a capture row: the place lives only in the entry
 * itself (POST /api/captures/:id "locate"). A location with coordinates becomes null, or just its words when the words
 * were the person's own (`said`); a place said with no coordinates stays, as the transcript holds it anyway.
 */
export function stripDevicePlaces(row: Record<string, unknown>): Record<string, unknown> {
  if (!row || typeof row !== "object" || Array.isArray(row)) return row;
  let changed = false;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    const loc = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
    const coords = !!loc && (isNum(loc.lat) || isNum(loc.lng));
    out[k] = coords
      ? loc.said === true && typeof loc.label === "string" && loc.label
        ? { label: loc.label }
        : null
      : v;
    if (coords) changed = true;
  }
  return changed ? out : row;
}

/**
 * The rows as every writer stores them on a capture row (captures.entries, and copies such as extraction data): no
 * device place ever, whatever path writes them (the web pipeline, the held picker, the voice agent's saves and moves).
 */
export function captureRowEntries(
  rows: readonly Record<string, unknown>[] | null | undefined,
): Record<string, unknown>[] {
  return (rows ?? []).map(stripDevicePlaces);
}

/**
 * A saved capture's rows as Notifications shows them: each row's location values taken from its record as it is now
 * (`records[i]` is the record of `rows[i]`, null once deleted), so a place attached after the save shows, and goes with
 * the entry when it is deleted.
 */
export function withRecordPlaces(
  fields: readonly { key: string; type: string }[],
  rows: readonly Record<string, unknown>[],
  records: readonly (Record<string, unknown> | null | undefined)[],
): Record<string, unknown>[] {
  const keys = fields.filter((f) => f.type === "location").map((f) => f.key);
  if (keys.length === 0) return [...rows];
  return rows.map((row, i) => {
    const rec = records[i];
    if (!rec) return row;
    const out = { ...row };
    for (const k of keys) if (k in rec) out[k] = rec[k];
    return out;
  });
}

/**
 * Whether an edit set, changed or cleared a place: some location field's value differs between the rows before and
 * after (compared as stored, so a cleared place counts). Once the person has touched a place it is theirs: the device's
 * position is never attached after the save (POST /api/captures/:id "confirm" with placeSet; skipLocate).
 */
export function touchesPlace(
  fields: readonly { key: string; type: string }[],
  before: readonly Record<string, unknown>[],
  after: readonly Record<string, unknown>[],
): boolean {
  const keys = fields.filter((f) => f.type === "location").map((f) => f.key);
  if (keys.length === 0) return false;
  const rows = Math.max(before.length, after.length);
  for (let i = 0; i < rows; i++) {
    for (const k of keys)
      if (JSON.stringify(before[i]?.[k] ?? null) !== JSON.stringify(after[i]?.[k] ?? null)) return true;
  }
  return false;
}
