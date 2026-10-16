// eas.json schema check without an Expo login (06-TESTING.md "Bundling and config"): the keys and value types EAS CLI
// accepts (docs.expo.dev/eas/json, the subset this app may use; an unknown key is a typo EAS would reject), plus the
// rules the app relies on: a simulator dev client, store-bound production, APP_VARIANT matching app.config.ts.
import type { ExpoConfig } from "expo/config";

import easFile from "../eas.json";

type Check = (value: unknown, at: string) => string[];

const fail = (at: string, want: string): string[] => [`${at}: expected ${want}`];
const bool: Check = (v, at) => (typeof v === "boolean" ? [] : fail(at, "a boolean"));
const str: Check = (v, at) => (typeof v === "string" && v.length > 0 ? [] : fail(at, "a non-empty string"));
const oneOf =
  (...values: unknown[]): Check =>
  (v, at) =>
    values.includes(v) ? [] : fail(at, `one of ${values.map((x) => JSON.stringify(x)).join(", ")}`);
const either =
  (...checks: Check[]): Check =>
  (v, at) =>
    checks.some((c) => c(v, at).length === 0) ? [] : fail(at, "a valid value");
const stringMap: Check = (v, at) =>
  v && typeof v === "object" && !Array.isArray(v)
    ? Object.entries(v).flatMap(([k, x]) => str(x, `${at}.${k}`))
    : fail(at, "an object of strings");
const strings: Check = (v, at) =>
  Array.isArray(v) ? v.flatMap((x, i) => str(x, `${at}[${i}]`)) : fail(at, "an array of strings");

/** An object whose keys must all be known. */
const shape =
  (fields: Record<string, Check>): Check =>
  (v, at) => {
    if (!v || typeof v !== "object" || Array.isArray(v)) return fail(at, "an object");
    return Object.entries(v).flatMap(([k, x]) =>
      fields[k] ? fields[k](x, `${at}.${k}`) : [`${at}.${k}: unknown key`],
    );
  };
const record =
  (each: Check): Check =>
  (v, at) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.entries(v).flatMap(([k, x]) => each(x, `${at}.${k}`))
      : fail(at, "an object");

const cache = shape({ disabled: bool, key: str, paths: strings });
const platformCommon = {
  image: str,
  resourceClass: oneOf("default", "medium", "large"),
  env: stringMap,
  cache,
  credentialsSource: oneOf("local", "remote"),
  distribution: oneOf("store", "internal"),
  developmentClient: bool,
  withoutCredentials: bool,
  buildArtifactPaths: strings,
  applicationArchivePath: str,
};
const ios = shape({
  ...platformCommon,
  simulator: bool,
  enterpriseProvisioning: oneOf("adhoc", "universal"),
  autoIncrement: either(bool, oneOf("version", "buildNumber")),
  buildConfiguration: str,
  scheme: str,
  bundler: str,
  fastlane: str,
  cocoapods: str,
});
const android = shape({
  ...platformCommon,
  buildType: oneOf("apk", "app-bundle"),
  gradleCommand: str,
  autoIncrement: either(bool, oneOf("version", "versionCode")),
  ndk: str,
});
const buildProfile = shape({
  extends: str,
  channel: str,
  environment: oneOf("development", "preview", "production"),
  node: str,
  pnpm: str,
  corepack: bool,
  prebuildCommand: str,
  autoIncrement: bool,
  ...platformCommon,
  ios,
  android,
});
const submitProfile = shape({
  extends: str,
  ios: shape({
    appleId: str,
    ascAppId: str,
    appleTeamId: str,
    sku: str,
    language: str,
    companyName: str,
    appName: str,
    bundleIdentifier: str,
    ascApiKeyPath: str,
    ascApiKeyIssuerId: str,
    ascApiKeyId: str,
    metadataPath: str,
  }),
  android: shape({
    serviceAccountKeyPath: str,
    track: oneOf("production", "beta", "alpha", "internal"),
    releaseStatus: oneOf("draft", "inProgress", "halted", "completed"),
    changesNotSentForReview: bool,
    applicationId: str,
    rollout: (v, at) => (typeof v === "number" && v >= 0 && v <= 1 ? [] : fail(at, "a number from 0 to 1")),
  }),
});
const easJson = shape({
  cli: shape({
    version: str,
    appVersionSource: oneOf("local", "remote"),
    requireCommit: bool,
    promptToConfigurePushNotifications: bool,
  }),
  build: record(buildProfile),
  submit: record(submitProfile),
});

type Profile = {
  extends?: string;
  developmentClient?: boolean;
  distribution?: string;
  env?: Record<string, string>;
  ios?: { simulator?: boolean };
};
type Eas = { cli?: { appVersionSource?: string }; build: Record<string, Profile>; submit?: Record<string, unknown> };

const eas = easFile as Eas;

/** app.config.ts as EAS evaluates it for a profile: with that profile's env. */
function configFor(variant: string | undefined): ExpoConfig {
  const before = process.env.APP_VARIANT;
  if (variant === undefined) delete process.env.APP_VARIANT;
  else process.env.APP_VARIANT = variant;
  try {
    let made: ExpoConfig | undefined;
    jest.isolateModules(() => {
      const make = (require("../app.config") as { default: (c: { config: object }) => ExpoConfig }).default;
      made = make({ config: {} });
    });
    return made as ExpoConfig;
  } finally {
    if (before === undefined) delete process.env.APP_VARIANT;
    else process.env.APP_VARIANT = before;
  }
}

/** Whether a config lets Android talk plain http (development only). */
const cleartext = (c: ExpoConfig) =>
  (c.plugins ?? []).some(
    (p) =>
      Array.isArray(p) &&
      p[0] === "expo-build-properties" &&
      (p[1] as { android?: { usesCleartextTraffic?: boolean } })?.android?.usesCleartextTraffic === true,
  );

describe("eas.json", () => {
  it("matches the EAS schema: known keys only, values of the right type", () => {
    expect(easJson(eas, "eas.json")).toEqual([]);
  });

  it("the schema check itself catches a typo and a wrong value", () => {
    const broken = { build: { development: { developmentClinet: true, ios: { simulator: "yes" } } } };
    expect(easJson(broken, "eas.json")).toEqual([
      "eas.json.build.development.developmentClinet: unknown key",
      "eas.json.build.development.ios.simulator: expected a boolean",
    ]);
  });

  it("has the three profiles: a simulator dev client, an internal preview and a store production", () => {
    const { development, preview, production } = eas.build;
    expect(development).toMatchObject({ developmentClient: true, distribution: "internal", ios: { simulator: true } });
    expect(preview).toMatchObject({ distribution: "internal" });
    expect(preview.developmentClient).toBeFalsy();
    expect(production.developmentClient).toBeFalsy();
    expect(production.distribution ?? "store").toBe("store");
  });

  it("sets APP_VARIANT to the profile name, and only the development build allows plain http", () => {
    for (const [name, profile] of Object.entries(eas.build)) {
      expect(profile.env?.APP_VARIANT).toBe(name);
      expect(cleartext(configFor(profile.env?.APP_VARIANT))).toBe(name === "development");
    }
    expect(cleartext(configFor(undefined))).toBe(false);
  });

  it("extends only profiles that exist, and submits only profiles that build", () => {
    for (const profile of Object.values(eas.build))
      if (profile.extends) expect(eas.build).toHaveProperty(profile.extends);
    for (const name of Object.keys(eas.submit ?? {})) expect(eas.build).toHaveProperty(name);
  });

  it("lets EAS own the build number (remote version source with auto-increment on production)", () => {
    expect(eas.cli?.appVersionSource).toBe("remote");
    expect(eas.build.production).toMatchObject({ autoIncrement: true });
  });
});
