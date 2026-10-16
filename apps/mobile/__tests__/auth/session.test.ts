import type { MeResponse } from "@storelah/shared/api/contracts";

import { ApiFailure } from "@/lib/api/client";
import { sessionState } from "@/lib/auth/session";
import { consentGivenAt, giveConsent, withdrawConsent } from "@/lib/consent";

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
});
