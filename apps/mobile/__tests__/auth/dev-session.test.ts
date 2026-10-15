import * as SecureStore from "expo-secure-store";

import { COOKIE_STORE_KEY, DEV_SESSION_ENABLED, devCookieJar, storeDevSession } from "@/lib/auth/dev-session";

describe("devCookieJar", () => {
  it("turns one session cookie header into the auth client's jar", () => {
    const jar = devCookieJar("better-auth.session_token=abc.def%2Bg%3D");
    expect(JSON.parse(jar ?? "null")).toEqual({
      "better-auth.session_token": { value: "abc.def%2Bg%3D", expires: null },
    });
    expect(devCookieJar("  __Secure-better-auth.session_token=x  ")).not.toBeNull();
  });

  it("keeps the value URL-encoded however many times the router decoded the link", () => {
    const value = (h: string) => JSON.parse(devCookieJar(h) ?? "{}")["better-auth.session_token"]?.value;
    const encoded = encodeURIComponent("tok.sig+/a=");
    expect(value(`better-auth.session_token=${encoded}`)).toBe(encoded);
    expect(value("better-auth.session_token=tok.sig+/a=")).toBe(encoded);
    expect(value("better-auth.session_token=tok.sig /a=")).toBe(encoded);
  });

  it("refuses anything but a single Better Auth session cookie", () => {
    for (const bad of [
      "",
      "=x",
      "better-auth.session_token=",
      "other=x",
      "better-auth.session_token=a; other=b",
      "better-auth.session_token=a\nb",
    ]) {
      expect(devCookieJar(bad)).toBeNull();
    }
  });
});

describe("storeDevSession", () => {
  it("does nothing in a build without EXPO_PUBLIC_E2E", async () => {
    expect(DEV_SESSION_ENABLED).toBe(false);
    await expect(storeDevSession("better-auth.session_token=x")).resolves.toBe(false);
    expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
    expect(COOKIE_STORE_KEY).toBe("storelah_cookie");
  });

  it("needs both a dev build and EXPO_PUBLIC_E2E=1", () => {
    const g = globalThis as unknown as { __DEV__: boolean };
    const enabled = (dev: boolean, flag: string | undefined): boolean => {
      const prevDev = g.__DEV__;
      const prevFlag = process.env.EXPO_PUBLIC_E2E;
      g.__DEV__ = dev;
      process.env.EXPO_PUBLIC_E2E = flag;
      if (flag === undefined) delete process.env.EXPO_PUBLIC_E2E;
      try {
        let value = false;
        jest.isolateModules(() => {
          value = (require("@/lib/auth/dev-session") as typeof import("@/lib/auth/dev-session")).DEV_SESSION_ENABLED;
        });
        return value;
      } finally {
        g.__DEV__ = prevDev;
        if (prevFlag === undefined) delete process.env.EXPO_PUBLIC_E2E;
        else process.env.EXPO_PUBLIC_E2E = prevFlag;
      }
    };
    expect(enabled(true, "1")).toBe(true);
    expect(enabled(false, "1")).toBe(false);
    expect(enabled(true, undefined)).toBe(false);
  });
});
