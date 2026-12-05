// Every call to the web API goes through apiFetch (01-BACKEND-CONTRACT.md "Client error map"): it sends the session
// cookie from SecureStore itself (credentials "omit"), names the platform in x-client and the blocks it can draw in
// x-catalogue, and turns a failed response into an ApiFailure whose `action` says what the UI does about it.
import { Platform } from "react-native";

import { CLIENT_HEADER } from "@storelah/shared/api/contracts";
import { classifyStatus, errorMessage, type ErrorAction } from "@storelah/shared/api/errors";
import { CATALOGUE_HEADER } from "@storelah/shared/blocks/catalogue";

import { namesExample } from "@/features/onboarding/script";
import { DRAWN_CATALOGUE } from "@/renderer/tree/drawn";

import { authClient } from "../auth/client";
import { API_URL } from "./config";

export { API_URL };

export class ApiFailure extends Error {
  readonly status: number;
  readonly action: ErrorAction;
  /** Seconds to wait before trying again (a 429's body or Retry-After header). */
  readonly retryAfter?: number;
  /** Every validation message a 400 carried (`errors[]` of records and templates), so a form can show them all. */
  readonly errors: readonly string[];

  constructor(
    status: number,
    action: ErrorAction,
    message: string,
    retryAfter?: number,
    errors: readonly string[] = [],
  ) {
    super(message);
    this.name = "ApiFailure";
    this.status = status;
    this.action = action;
    this.retryAfter = retryAfter;
    this.errors = errors;
  }
}

/**
 * A failed request in words: when the server answered, its message and every other validation reason it sent (one per
 * line); else `offline`, which says what did not happen and how to fix it (the request never got an answer).
 */
export function failureText(e: unknown, offline = "Check your connection, then try again."): string {
  if (!(e instanceof ApiFailure)) return offline;
  return [e.message, ...e.errors.filter((m) => m !== e.message)].join("\n");
}

const authLost = new Set<() => void>();

/** Runs `cb` when a request that carried a session cookie is answered 401. Returns the unsubscribe. */
export function onAuthLost(cb: () => void): () => void {
  authLost.add(cb);
  return () => {
    authLost.delete(cb);
  };
}

function retryAfterOf(res: Pick<Response, "headers">, body: unknown): number | undefined {
  const fromBody = (body as { retryAfter?: unknown } | null)?.retryAfter;
  if (typeof fromBody === "number" && Number.isFinite(fromBody)) return fromBody;
  const header = Number(res.headers.get("retry-after"));
  return res.headers.has("retry-after") && Number.isFinite(header) ? header : undefined;
}

function errorsOf(body: unknown): string[] {
  const list = (body as { errors?: unknown } | null)?.errors;
  return Array.isArray(list) ? list.filter((e): e is string => typeof e === "string" && e !== "") : [];
}

async function readBody(res: Pick<Response, "text">): Promise<unknown> {
  const text = await res.text().catch(() => "");
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** `extra` plus the session cookie from SecureStore, x-client and x-catalogue (the newest catalogue this build draws): what every request to the API carries. */
export async function authHeaders(extra?: HeadersInit): Promise<Headers> {
  const cookie = await authClient.getCookie();
  const headers = new Headers(extra);
  headers.set(CLIENT_HEADER, Platform.OS);
  headers.set(CATALOGUE_HEADER, String(DRAWN_CATALOGUE));
  if (cookie) headers.set("cookie", cookie);
  return headers;
}

/** What a request about one of the first-open tour's example rows says: it is refused on the phone, never sent. */
export const EXAMPLE_ONLY = "This is only an example, so it isn't saved.";

/** `path` is a `routes.*()` path. JSON in, JSON out; a body-less success resolves to null. */
export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  // Round 93: the tour's example rows live on the phone only (features/onboarding), so nothing about one leaves it.
  if (namesExample(path, init.body)) throw new ApiFailure(422, "error", EXAMPLE_ONLY);
  const headers = await authHeaders(init.headers);
  const cookie = headers.has("cookie");
  headers.set("accept", "application/json");
  if (init.body != null && typeof init.body === "string" && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }

  const res = await fetch(`${API_URL}${path}`, { ...init, headers, credentials: "omit" });
  if (res.ok) return (await readBody(res)) as T;
  throw await failureOf(res, cookie);
}

/** The ApiFailure for a failed response; a 401 to a request that carried the cookie also tells `onAuthLost`. */
export async function failureOf(
  res: Pick<Response, "status" | "headers" | "text">,
  sentCookie: boolean,
): Promise<ApiFailure> {
  const body = await readBody(res);
  const action = classifyStatus(res.status, body);
  if (action === "signIn" && sentCookie) for (const cb of [...authLost]) cb();
  return new ApiFailure(
    res.status,
    action,
    errorMessage(body),
    action === "limited" ? retryAfterOf(res, body) : undefined,
    errorsOf(body),
  );
}

/** apiFetch with a JSON body. */
export function apiPost<T>(path: string, json: unknown, init: RequestInit = {}): Promise<T> {
  return apiFetch<T>(path, { ...init, method: "POST", body: JSON.stringify(json) });
}
