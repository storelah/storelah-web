import { CATALOGUE_HEADER } from "@storelah/shared/blocks/catalogue";
import { PRERELEASE_MESSAGE, SIGN_IN_MESSAGE } from "@storelah/shared/api/errors";

import { ApiFailure, apiFetch, apiPost, failureText, onAuthLost } from "@/lib/api/client";
import { authClient } from "@/lib/auth/client";
import { DRAWN_CATALOGUE } from "@/renderer/tree/drawn";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

const getCookie = authClient.getCookie as jest.Mock;
const fetchMock = jest.fn();
globalThis.fetch = fetchMock;

function respond(status: number, body: unknown, headers: Record<string, string> = {}) {
  fetchMock.mockResolvedValueOnce(
    new Response(body == null ? null : JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json", ...headers },
    }),
  );
}

async function failure(): Promise<ApiFailure> {
  const err = await apiFetch("/api/me").catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ApiFailure);
  return err as ApiFailure;
}

beforeEach(() => {
  fetchMock.mockReset();
  getCookie.mockResolvedValue("storelah.session=abc");
});

describe("apiFetch request", () => {
  it("sends the stored cookie, x-client and JSON, never browser credentials", async () => {
    respond(200, { ok: true });
    await apiPost("/api/waitlist", { email: "a@b.co" });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = new Headers(init.headers);
    expect(url).toMatch(/^https?:\/\/.+\/api\/waitlist$/);
    expect(init.credentials).toBe("omit");
    expect(init.method).toBe("POST");
    expect(headers.get("cookie")).toBe("storelah.session=abc");
    expect(headers.get("x-client")).toBe("ios");
    expect(headers.get("content-type")).toBe("application/json");
    expect(init.body).toBe(JSON.stringify({ email: "a@b.co" }));
  });

  it("says which blocks this build can draw, so the server shows the templates built from them", async () => {
    respond(200, { ok: true });
    await apiPost("/api/waitlist", { email: "a@b.co" });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(new Headers(init.headers).get(CATALOGUE_HEADER)).toBe(String(DRAWN_CATALOGUE));
    expect(CATALOGUE_HEADER).toBe("x-catalogue");
  });

  it("returns the JSON body, and null for an empty success", async () => {
    respond(200, { signedIn: true });
    await expect(apiFetch("/api/me")).resolves.toEqual({ signedIn: true });
    respond(204, null);
    await expect(apiFetch("/api/x")).resolves.toBeNull();
  });
});

describe("client error map (01-BACKEND-CONTRACT.md)", () => {
  it("401: signIn, and tells the session it is lost", async () => {
    const lost = jest.fn();
    const off = onAuthLost(lost);
    respond(401, { error: SIGN_IN_MESSAGE });
    const err = await failure();
    expect([err.status, err.action, err.message]).toEqual([401, "signIn", SIGN_IN_MESSAGE]);
    expect(lost).toHaveBeenCalledTimes(1);
    off();
  });

  it("401 without a cookie is not a lost session", async () => {
    const lost = jest.fn();
    const off = onAuthLost(lost);
    getCookie.mockResolvedValue("");
    respond(401, { error: SIGN_IN_MESSAGE });
    expect((await failure()).action).toBe("signIn");
    expect(lost).not.toHaveBeenCalled();
    off();
  });

  it("403 with the pre-release message: invite", async () => {
    respond(403, { error: PRERELEASE_MESSAGE });
    expect((await failure()).action).toBe("invite");
  });

  it("403 otherwise: readOnly", async () => {
    respond(403, { error: "This account is read-only." });
    const err = await failure();
    expect([err.action, err.message]).toEqual(["readOnly", "This account is read-only."]);
  });

  it("409: conflict with the server's message", async () => {
    respond(409, { error: "A build reply is already running." });
    const err = await failure();
    expect([err.action, err.message]).toEqual(["conflict", "A build reply is already running."]);
  });

  it("429: limited with retryAfter from the body, else the Retry-After header", async () => {
    respond(429, { error: "Weekly limit reached.", retryAfter: 120, quota: {} });
    let err = await failure();
    expect([err.action, err.message, err.retryAfter]).toEqual(["limited", "Weekly limit reached.", 120]);
    respond(429, { error: "Slow down." }, { "retry-after": "30" });
    err = await failure();
    expect(err.retryAfter).toBe(30);
  });

  it("503: retry", async () => {
    respond(503, { error: "Try again shortly." });
    expect((await failure()).action).toBe("retry");
  });

  it("pre-release pass 400 and 429 (no retryAfter): message verbatim", async () => {
    respond(400, { error: "That code isn't right." });
    let err = await failure();
    expect([err.action, err.message]).toEqual(["error", "That code isn't right."]);
    respond(429, { error: "Too many tries. Wait a few minutes." });
    err = await failure();
    expect([err.action, err.message, err.retryAfter]).toEqual([
      "limited",
      "Too many tries. Wait a few minutes.",
      undefined,
    ]);
  });

  it("validation failures carry their first error; anything else falls back", async () => {
    respond(422, { ok: false, errors: ["Amount must be a number."] });
    expect((await failure()).message).toBe("Amount must be a number.");
    respond(500, null);
    const err = await failure();
    expect([err.action, err.message]).toEqual(["error", "Something went wrong. Try again."]);
  });
});

describe("failureText", () => {
  it("is the server's message and every other reason it sent, one per line", () => {
    expect(failureText(new ApiFailure(400, "error", "Nope"))).toBe("Nope");
    expect(failureText(new ApiFailure(400, "error", "No tables", undefined, ["No tables", "No cards"]))).toBe(
      "No tables\nNo cards",
    );
    expect(failureText(new ApiFailure(400, "error", "Not a working template.", undefined, ["No tables"]))).toBe(
      "Not a working template.\nNo tables",
    );
  });

  it("says what to do when the request never got an answer", () => {
    expect(failureText(new TypeError("Network request failed"))).toBe("Check your connection, then try again.");
    expect(failureText(new TypeError("Network request failed"), "Not saved.")).toBe("Not saved.");
  });
});
