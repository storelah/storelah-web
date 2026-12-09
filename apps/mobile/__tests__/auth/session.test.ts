import type { MeResponse } from "@storelah/shared/api/contracts";

import { ApiFailure } from "@/lib/api/client";
import { sessionState } from "@/lib/auth/session";
import {
  agreeBeforeSignIn,
  claimPendingConsent,
  clearPendingConsent,
  consentGivenAt,
  giveConsent,
  pendingConsentAt,
  withdrawConsent,
} from "@/lib/consent";

jest.mock("@/lib/auth/client", () => ({ authClient: {} }));

const me = (over: Partial<MeResponse> = {}): MeResponse => ({
  signedIn: true,
  admitted: true,
  gate: true,
  user: { id: "u1", name: "Ana", email: "ana@example.com", image: null, role: "user" },
  readOnly: false,
  usage: [],
  ...over,
});

describe("sessionState", () => {
  it("loads until /api/me answers, and through failures that are not about auth", () => {
    expect(sessionState({}, false)).toBe("loading");
    expect(sessionState({ error: new TypeError("Network request failed") }, true)).toBe("loading");
    expect(sessionState({ error: new ApiFailure(503, "retry", "Down") }, true)).toBe("loading");
  });

  it("maps auth failures without an answer", () => {
    expect(sessionState({ error: new ApiFailure(401, "signIn", "Sign in") }, true)).toBe("signedOut");
    expect(sessionState({ error: new ApiFailure(403, "invite", "Code") }, true)).toBe("needsCode");
    expect(sessionState({ error: new ApiFailure(403, "readOnly", "Nope") }, true)).toBe("readOnly");
  });

  it("asks for the code while the gate is on and the user is not admitted", () => {
    expect(sessionState({ me: me({ admitted: false }) }, true)).toBe("needsCode");
    expect(sessionState({ me: me({ admitted: false, gate: false }) }, true)).toBe("ready");
  });

  it("read-only skips consent", () => {
    expect(sessionState({ me: me({ readOnly: true }) }, false)).toBe("readOnly");
  });

  it("needs consent on the device or on the server", () => {
    expect(sessionState({ me: me() }, false)).toBe("needsConsent");
    expect(sessionState({ me: me() }, true)).toBe("ready");
    expect(sessionState({ me: me({ aiConsentAt: "2026-10-01T00:00:00Z" }) }, false)).toBe("ready");
  });

  it("consent given by one user does not satisfy the gate for another on the same device", () => {
    withdrawConsent();
    giveConsent("userA");
    const userB = me({ user: { id: "userB", name: "Bo", email: "bo@example.com", image: null, role: "user" } });
    expect(consentGivenAt("userA")).not.toBeNull();
    expect(sessionState({ me: userB }, consentGivenAt(userB.user.id) != null)).toBe("needsConsent");
    giveConsent("userB");
    expect(sessionState({ me: userB }, consentGivenAt(userB.user.id) != null)).toBe("ready");
    expect(consentGivenAt("userA")).toBeNull();
    withdrawConsent();
  });

  it("keeps the last answer when a refetch fails", () => {
    expect(sessionState({ me: me(), error: new TypeError("offline") }, true)).toBe("ready");
  });

  it("lets the user in on an agreement from Sign in that is about to be given to them", () => {
    expect(sessionState({ me: me() }, false, true)).toBe("ready");
    expect(sessionState({ me: me() }, false, false)).toBe("needsConsent");
  });

  it("an agreement from Sign in never lets anyone past the code or into a signed-out session", () => {
    expect(sessionState({ me: me({ admitted: false }) }, false, true)).toBe("needsCode");
    expect(sessionState({ error: new ApiFailure(401, "signIn", "Sign in") }, false, true)).toBe("signedOut");
    expect(sessionState({}, false, true)).toBe("loading");
  });
});

describe("the agreement from Sign in", () => {
  beforeEach(() => withdrawConsent());

  it("waits on the device with no user until /api/me names one, who takes it at the time Continue was pressed", () => {
    agreeBeforeSignIn(new Date("2026-12-09T03:00:00.000Z"));
    expect(pendingConsentAt()).toBe("2026-12-09T03:00:00.000Z");
    expect(consentGivenAt("u1")).toBeNull();
    expect(claimPendingConsent("u1")).toBe(true);
    expect(consentGivenAt("u1")).toBe("2026-12-09T03:00:00.000Z");
    expect(pendingConsentAt()).toBeNull();
    // Given once: the next answer finds nothing to claim, and another user gets nothing from it.
    expect(claimPendingConsent("u2")).toBe(false);
    expect(consentGivenAt("u2")).toBeNull();
  });

  it("keeps the time this user already agreed at on this device", () => {
    giveConsent("u1", new Date("2026-11-01T00:00:00.000Z"));
    agreeBeforeSignIn(new Date("2026-12-09T03:00:00.000Z"));
    expect(claimPendingConsent("u1")).toBe(true);
    expect(consentGivenAt("u1")).toBe("2026-11-01T00:00:00.000Z");
    expect(pendingConsentAt()).toBeNull();
  });

  it("goes when the sign-in it was for did not happen, and on sign-out", () => {
    agreeBeforeSignIn();
    clearPendingConsent();
    expect(pendingConsentAt()).toBeNull();
    expect(claimPendingConsent("u1")).toBe(false);
    agreeBeforeSignIn();
    giveConsent("u1");
    withdrawConsent();
    expect(pendingConsentAt()).toBeNull();
    expect(consentGivenAt("u1")).toBeNull();
  });
});
