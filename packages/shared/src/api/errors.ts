// The error bodies the web API answers with, and what a client does about each status (docs: 01-BACKEND-CONTRACT,
// "Client error map"). The server sends these exact messages (src/lib/access.ts, src/proxy.ts import them from here),
// so a client can tell a 403 for the invite screen from a read-only one.
/* eslint-disable @typescript-eslint/no-redeclare -- a TypeBox schema and its Static type share a name */
import { Type, type Static } from "@sinclair/typebox";

/** 401 from every member route (src/lib/access.ts, src/proxy.ts). The web imports this; keep the one copy. */
export const SIGN_IN_MESSAGE = "Sign in to continue.";
/** 403 when signed in without the pre-release code (AccessDenied in src/lib/access.ts imports it). Any other 403 is a
 *  read-only session. */
export const PRERELEASE_MESSAGE = "Enter the pre-release code to continue.";

/** Any 4xx/5xx: `{error}`; a 429 adds `retryAfter` (seconds, also the Retry-After header) and `quota` for a weekly
 *  quota (src/lib/rate-limit.ts). */
export const ApiError = Type.Object({
  error: Type.String(),
  retryAfter: Type.Optional(Type.Number()),
  quota: Type.Optional(Type.Unknown()),
});
export type ApiError = Static<typeof ApiError>;

/** Validation failures, in the three shapes the routes use. */
export const RecordsFailure = Type.Object({ ok: Type.Literal(false), errors: Type.Array(Type.String()) }); // records
export const FieldsFailure = Type.Object({ ok: Type.Literal(false), error: Type.String() }); // collections/[id]/fields
export const TemplatesFailure = Type.Object({ error: Type.String(), errors: Type.Array(Type.String()) }); // templates
export const ValidationFailure = Type.Union([RecordsFailure, FieldsFailure, TemplatesFailure]);
export type ValidationFailure = Static<typeof ValidationFailure>;

/** What the client does: sign in again, show the invite screen, show the read-only banner, show the message (409),
 *  show the message with its wait (429), back off and retry (503), or show the message. */
export type ErrorAction = "signIn" | "invite" | "readOnly" | "conflict" | "limited" | "retry" | "error";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** The message a failed response carries (`error`, else the first of `errors`), or `fallback`. */
export function errorMessage(body: unknown, fallback = "Something went wrong. Try again."): string {
  if (!isObject(body)) return fallback;
  if (typeof body.error === "string" && body.error) return body.error;
  const first = Array.isArray(body.errors) ? body.errors[0] : undefined;
  return typeof first === "string" && first ? first : fallback;
}

/** The client's action for a failed response's status and body. */
export function classifyStatus(status: number, body: unknown): ErrorAction {
  if (status === 401) return "signIn";
  if (status === 403) return isObject(body) && body.error === PRERELEASE_MESSAGE ? "invite" : "readOnly";
  if (status === 409) return "conflict";
  if (status === 429) return "limited";
  if (status === 503) return "retry";
  return "error";
}
