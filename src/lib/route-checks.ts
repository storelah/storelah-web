// Request-body checks that route handlers run through the shared contracts (packages/shared/src/api/contracts.ts),
// so the Expo app and the web routes agree on what is accepted (01-BACKEND-CONTRACT §4.2 #10). They live here because a
// Next 16 route file may export only its handlers. Fixture tests: agent/tests/route-contracts.test.ts.
//
// Also the checks for request values that reach a typed SQL cast (an id in a uuid column, a cursor's timestamp): one
// that does not fit is refused before the query, so a bad id is a plain 404, never a database error.
import { Type } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";
import { AddFieldRequest, CaptureActionRequest, FieldContextRequest, ComponentOrderRequest, DevicePositionBody, NumbersRequest, UUID_PATTERN } from "@storelah/shared/api/contracts";
import type { MoneyCommand } from "@storelah/shared/money/commands";
import type { DevicePosition } from "@storelah/shared/location";
import { MAX_AGE_MS } from "@storelah/shared/capture/outbox-core";

/**
 * The request's JSON body when it is an object (`{...}`), else null: no body, not JSON, or JSON that is `null`, text, a
 * number or a list. Read every route body with it: `req.json()` alone throws on bad JSON, and reading a property of a
 * `null` body throws too, and either came back a 500 the clients retry. A route answers null with a 400, or reads `?? {}`.
 */
export async function jsonObject(req: Request): Promise<Record<string, unknown> | null> {
  const body: unknown = await req.json().catch(() => null);
  return body !== null && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
}

/** PUT /api/apps/[slug]/components/order: the 1-200 component ids (UUIDs, either case), or null when the body is not that. */
export function orderIds(body: unknown): string[] | null {
  return Value.Check(ComponentOrderRequest, body) ? body.ids : null;
}

/** POST /api/apps/[slug]/numbers: the one command the body carries, checked whole (NumbersRequest), or null. */
export function numbersCommand(body: unknown): MoneyCommand | null {
  return Value.Check(NumbersRequest, body) ? (body.command satisfies MoneyCommand) : null;
}

/**
 * Only the `action` of POST /api/captures/[id], built from CaptureActionRequest's own variants. The whole union is not
 * checked: `entries` and `collectionId` keep the route's lenient normalisation (a bad value is dropped, not refused).
 */
const CaptureAction = Type.Object({ action: Type.Union(CaptureActionRequest.anyOf.map((v) => v.properties.action)) });

/** "confirm", "discard" or "locate", or null when the body has no such `action`. */
export function captureAction(body: unknown): "confirm" | "discard" | "locate" | null {
  return Value.Check(CaptureAction, body) ? body.action : null;
}

/** The device position of a "locate" body, checked whole (DevicePositionBody), or null. */
export function devicePosition(body: unknown): DevicePosition | null {
  const loc = (body as { location?: unknown } | null)?.location;
  return Value.Check(DevicePositionBody, loc) ? loc : null;
}

/** An ISO 8601 date and time (what outbox-core recordedAt sends); a bare number or word is not one. */
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/**
 * POST /api/capture's `recordedAt` for the locate window: the client's own recording time (an ISO 8601 instant, as the
 * outbox sends it, or ms since the epoch as a number or digits), clamped to no later than now and no earlier than the
 * outbox keeps an entry (MAX_AGE_MS, plus a day for clock drift); null when absent or not a time. Stored as
 * captures.recorded_at and only ever used to judge whether the device's position still describes where the entry was
 * made (src/lib/ingest/locate.ts): it can only make that judgement stricter. (The capture's date is set apart, from the
 * same field, by src/lib/ingest/upload.ts recordedAtOf, which ignores a time it cannot trust instead of clamping it.)
 */
export function recordedAtForLocate(v: unknown, now = Date.now()): Date | null {
  const text = typeof v === "string" ? v.trim() : "";
  const ms =
    typeof v === "number"
      ? v
      : /^\d{10,16}$/.test(text)
        ? Number(text)
        : text.length <= 40 && ISO_INSTANT.test(text)
          ? Date.parse(text)
          : NaN;
  if (!Number.isFinite(ms)) return null;
  return new Date(Math.max(now - MAX_AGE_MS - 86_400_000, Math.min(now, ms)));
}

/** CaptureActionRequest's own `entries`: a list of rows, each a JSON object. */
const CaptureEntries = CaptureActionRequest.anyOf[0].properties.entries;

/**
 * The `entries` of a POST /api/captures/[id] confirm: [] when left out or not a list (the server then builds the rows),
 * else the rows when every one is an object, else null (a row that is `null`, text, a number or a list), which the route
 * refuses with a 400 before it counts the request: such a row threw inside confirmCapture, a 500 the clients retried,
 * each retry using up another Ingest slot.
 */
export function captureEntries(body: Record<string, unknown>): Record<string, unknown>[] | null {
  if (!Array.isArray(body.entries)) return [];
  return Value.Check(CaptureEntries, body.entries) ? body.entries : null;
}

/**
 * POST /api/collections/[id]/fields: the body as AddFieldRequest, or null when it is not that (no body, a label that is
 * not text, choices that are not a list), so the route answers a plain 400 instead of failing inside addField.
 */
export function newFieldInput(body: unknown): AddFieldRequest | null {
  return Value.Check(AddFieldRequest, body) ? body : null;
}

/**
 * PATCH /api/collections/[id]/fields/[fieldId]: the column's new context, or why the body is refused. Only
 * `description` may be sent (a column's key, name and type never change); blank asks for one to be written.
 */
export function fieldContextInput(body: unknown): { ok: true; description: string } | { ok: false; error: string } {
  if (Value.Check(FieldContextRequest, body)) return { ok: true, description: body.description };
  const sent = body !== null && typeof body === "object" && !Array.isArray(body) ? Object.keys(body) : [];
  if (sent.some((k) => k !== "description")) return { ok: false, error: "Only a column's context can be changed." };
  const d = (body as { description?: unknown } | null)?.description;
  if (typeof d === "string") return { ok: false, error: "A column's context can be at most 200 characters." };
  return { ok: false, error: "Send the column's context as description." };
}

const UUID = new RegExp(UUID_PATTERN);

/** A UUID (either case). Check an id from a URL, a body or a cursor with it before it reaches a uuid column. */
export function isUuid(v: unknown): v is string {
  return typeof v === "string" && UUID.test(v);
}

// Postgres timestamptz text (`created_at::text`, what the cursors carry) or ISO 8601: date, time, optional fraction and
// zone. The ranges are checked in isTimestampText, so `::timestamptz` cannot refuse a value that passes.
const TIMESTAMP = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(?:Z|[+-](\d{2})(?::?(\d{2}))?(?::?(\d{2}))?)?$/;

/** A timestamp Postgres casts to timestamptz without an error: a real calendar day and time, a zone within ±15:59:59. */
export function isTimestampText(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const m = TIMESTAMP.exec(v);
  if (!m) return false;
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number);
  const day = new Date(Date.UTC(y, mo - 1, d));
  const realDay = y >= 1000 && day.getUTCFullYear() === y && day.getUTCMonth() === mo - 1 && day.getUTCDate() === d;
  const zone = m.slice(7).map((x) => Number(x ?? 0));
  return realDay && h < 24 && mi < 60 && s < 60 && zone[0] <= 15 && zone[1] < 60 && zone[2] < 60;
}

/** A cursor's entry number: an integer a Postgres `integer` column (records.seq) can be compared with. */
export function isSeq(v: unknown): v is number {
  return Number.isInteger(v) && Math.abs(v as number) <= 2_147_483_647;
}
