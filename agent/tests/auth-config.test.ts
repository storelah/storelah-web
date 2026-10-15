/**
 * Sign-in for the mobile app (src/lib/auth.ts): storelah:// is a trusted origin, dev-build origins only outside
 * production, Apple only when configured (checked against the app's bundle id), Google and Apple accounts link, and
 * the expo() plugin runs before nextCookies(). With TEST_DATABASE_URL set it also starts a Google sign-in the way the
 * app does (an `expo-origin` header, no Origin) and gets the provider URL back; an untrusted callback is refused.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";

const url = process.env.TEST_DATABASE_URL;
const ENV = process.env as Record<string, string | undefined>;
// auth.ts reads its configuration when it is loaded: set it first. Without a test database the pool is never used.
ENV.DATABASE_URL = url ?? "postgres://unused:unused@127.0.0.1:1/unused";
ENV.BETTER_AUTH_SECRET ||= "test-secret-test-secret-test-secret-0123";
ENV.BETTER_AUTH_URL = "http://localhost:3000";
ENV.GOOGLE_CLIENT_ID = "google-client-id";
ENV.GOOGLE_CLIENT_SECRET = "google-client-secret";

type Mod = typeof import("@/lib/auth");
let mod: Mod;
before(async () => {
  mod = await import("@/lib/auth");
});

/** env.auth() under the given variables, restoring them afterwards. */
async function authEnv(vars: Record<string, string | undefined>) {
  const { env } = await import("@/lib/env");
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, ENV[k]]));
  Object.assign(ENV, vars);
  for (const [k, v] of Object.entries(vars)) if (v === undefined) delete ENV[k];
  try {
    return env.auth();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete ENV[k];
      else ENV[k] = v;
    }
  }
}

describe("auth configuration", () => {
  test("the app's scheme is always trusted; dev-build origins only outside production", async () => {
    const dev = await authEnv({ NODE_ENV: "development", MOBILE_DEV_ORIGINS: " exp://192.168.1.5:8081 , exp://10.0.0.2:8081," });
    assert.deepEqual(dev.mobileDevOrigins, ["exp://192.168.1.5:8081", "exp://10.0.0.2:8081"]);
    assert.deepEqual(mod.trustedOrigins(dev), ["storelah://", "exp://192.168.1.5:8081", "exp://10.0.0.2:8081"]);

    const prod = await authEnv({ NODE_ENV: "production", MOBILE_DEV_ORIGINS: "exp://192.168.1.5:8081" });
    assert.deepEqual(mod.trustedOrigins(prod), ["storelah://"]);
  });

  test("Apple is off until both values are set, and checks the app's bundle id", async () => {
    const none = await authEnv({ APPLE_CLIENT_ID: "com.storelah.web", APPLE_CLIENT_SECRET: undefined });
    assert.equal(none.apple, null);
    assert.equal("apple" in mod.socialProviders(none), false);

    const on = await authEnv({ APPLE_CLIENT_ID: "com.storelah.web", APPLE_CLIENT_SECRET: "jwt" });
    const providers = mod.socialProviders(on);
    assert.deepEqual(providers.apple, { clientId: "com.storelah.web", clientSecret: "jwt", appBundleIdentifier: "com.storelah.app" });
    assert.equal(providers.google?.prompt, "select_account");
  });

  test("the running instance: expo() before nextCookies(), Google and Apple accounts link", () => {
    const options = mod.auth.options;
    assert.deepEqual(
      options.plugins?.map((p) => p.id),
      ["expo", "next-cookies"],
    );
    assert.deepEqual(options.account?.accountLinking, { enabled: true, trustedProviders: ["google", "apple"] });
    assert.ok((options.trustedOrigins as string[]).includes("storelah://"));
    assert.equal(options.user?.deleteUser?.enabled, true);
    assert.equal(options.user?.deleteUser?.beforeDelete, mod.beforeDeleteUser);
  });

  test("deleting an account is refused while an admin simulates one", async () => {
    const request = new Request("http://localhost:3000/api/auth/delete-user", { method: "POST", headers: { cookie: "a=1; storelah.simulate=token" } });
    assert.equal(mod.isSimulating(request), true);
    assert.equal(mod.isSimulating(new Request("http://localhost:3000/", { headers: { cookie: "x.storelah.simulate=1" } })), false);
    await assert.rejects(mod.beforeDeleteUser({ id: "nobody", tenantId: null }, request), (e: unknown) => (e as { status?: string }).status === "FORBIDDEN");
  });
});

describe("mobile sign-in request", { skip: url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it" }, () => {
  /** The OAuth states this test made (auth_verifications rows), removed afterwards. */
  const states: string[] = [];
  after(async () => {
    const [{ db, pool }, { authVerifications }, { inArray }] = await Promise.all([import("@/lib/db/client"), import("@/lib/db/schema"), import("drizzle-orm")]);
    if (states.length) await db.delete(authVerifications).where(inArray(authVerifications.identifier, states.map((s) => `auth-state:${s}`)));
    await pool.end();
  });

  const signIn = (callbackURL: string) =>
    mod.auth.handler(
      new Request("http://localhost:3000/api/auth/sign-in/social", {
        method: "POST",
        headers: { "content-type": "application/json", "expo-origin": "storelah://" },
        body: JSON.stringify({ provider: "google", callbackURL }),
      }),
    );

  test("from the app it returns Google's authorization URL", async () => {
    const res = await signIn("storelah://");
    assert.equal(res.status, 200);
    const { url: authorizationUrl = "" } = (await res.json()) as { url?: string };
    assert.ok(authorizationUrl.startsWith("https://accounts.google.com/"), authorizationUrl);
    states.push(new URL(authorizationUrl).searchParams.get("state") ?? "");
  });

  test("a callback outside the trusted origins is refused", async () => {
    assert.equal((await signIn("evil://steal")).status, 403);
  });
});
