/**
 * Generates APPLE_CLIENT_SECRET, the client-secret JWT Better Auth sends to Apple's token endpoint (Apple's code flow and
 * token refresh; the iOS app's idToken sign-in never sends it). Apple caps its lifetime at 6 months, so it is
 * regenerated on a schedule (runbook: docs/setup/railway.md, "Apple client secret").
 *
 * Usage: pnpm auth:apple-secret <path/to/AuthKey_XXXXXXXXXX.p8> [--days 180]
 * Reads APPLE_TEAM_ID, APPLE_KEY_ID and APPLE_CLIENT_ID (the Services ID or bundle id) from the environment or .env;
 * APPLE_KEY_PATH may replace the positional path. Prints the JWT and its expiry to stdout and never writes it to disk.
 */
import { createPrivateKey, sign, type KeyObject } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const DAY_S = 86_400;
/** Apple's documented ceiling for the client-secret lifetime (about 6 months). */
export const APPLE_MAX_TTL_S = 15_777_000;
export const DEFAULT_TTL_S = 180 * DAY_S;
/** Rotate a month before expiry: the calendar reminder sits at 5 months. */
export const REMIND_AFTER_S = 150 * DAY_S;
const AUDIENCE = "https://appleid.apple.com";

export interface AppleSecretInput {
  teamId: string;
  keyId: string;
  clientId: string;
  /** Contents of the .p8 file (PKCS#8 PEM, EC P-256). */
  privateKeyPem: string;
  /** Unix seconds; defaults to now. */
  now?: number;
  ttlSeconds?: number;
}

export interface AppleSecret {
  token: string;
  issuedAt: Date;
  expiresAt: Date;
  remindAt: Date;
}

const b64url = (data: string | Buffer) => Buffer.from(data).toString("base64url");

function loadP256Key(pem: string): KeyObject {
  let key: KeyObject;
  try {
    key = createPrivateKey(pem);
  } catch {
    throw new Error("The .p8 file is not a readable private key (expected the PEM file downloaded from Apple).");
  }
  if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1") {
    throw new Error("The .p8 key must be an EC P-256 key (a Sign in with Apple key from Certificates, IDs & Profiles > Keys).");
  }
  return key;
}

/** Signs the client-secret JWT (ES256). Throws on a missing input, a non-P-256 key or a lifetime over 6 months. */
export function createAppleClientSecret(input: AppleSecretInput): AppleSecret {
  const teamId = input.teamId.trim();
  const keyId = input.keyId.trim();
  const clientId = input.clientId.trim();
  if (!teamId) throw new Error("APPLE_TEAM_ID is required (10 characters, top right of the Apple Developer account).");
  if (!keyId) throw new Error("APPLE_KEY_ID is required (the 10-character id of the .p8 key).");
  if (!clientId) throw new Error("APPLE_CLIENT_ID is required (the Services ID or the bundle id).");
  const ttl = input.ttlSeconds ?? DEFAULT_TTL_S;
  if (!Number.isInteger(ttl) || ttl <= 0) throw new Error("The lifetime must be a whole, positive number of seconds.");
  if (ttl > APPLE_MAX_TTL_S) throw new Error(`Apple rejects a client secret that lives longer than 6 months (${APPLE_MAX_TTL_S} s); asked for ${ttl} s.`);
  const key = loadP256Key(input.privateKeyPem);

  const iat = input.now ?? Math.floor(Date.now() / 1000);
  const exp = iat + ttl;
  const header = { alg: "ES256", kid: keyId };
  const claims = { iss: teamId, iat, exp, aud: AUDIENCE, sub: clientId };
  const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`;
  // JWS ES256 wants the raw 64-byte r||s signature, not DER.
  const signature = sign("sha256", Buffer.from(signingInput), { key, dsaEncoding: "ieee-p1363" });
  return {
    token: `${signingInput}.${b64url(signature)}`,
    issuedAt: new Date(iat * 1000),
    expiresAt: new Date(exp * 1000),
    remindAt: new Date(Math.min(iat + REMIND_AFTER_S, exp) * 1000),
  };
}

const USAGE = "Usage: pnpm auth:apple-secret <path/to/AuthKey_XXXXXXXXXX.p8> [--days 180]  (env: APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_CLIENT_ID)";

function parseArgs(argv: readonly string[]) {
  let keyPath: string | undefined;
  let days: number | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--days") {
      const value = argv[++i];
      days = Number(value);
      if (!value || !Number.isInteger(days) || days <= 0) throw new Error(`--days needs a whole number of days. ${USAGE}`);
    } else if (arg === "-h" || arg === "--help") {
      return { help: true as const };
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown option ${arg}. ${USAGE}`);
    } else if (keyPath) {
      throw new Error(`Only one .p8 path is accepted. ${USAGE}`);
    } else {
      keyPath = arg;
    }
  }
  return { help: false as const, keyPath, days };
}

const isoDate = (d: Date) => d.toISOString().slice(0, 10);

/** The CLI body, injectable for tests: returns the lines it would print. */
export function run(argv: readonly string[], env: Readonly<Record<string, string | undefined>>, readKey: (path: string) => string = (p) => readFileSync(p, "utf8"), now?: number): string[] {
  const args = parseArgs(argv);
  if (args.help) return [USAGE];
  const keyPath = args.keyPath ?? env.APPLE_KEY_PATH;
  if (!keyPath) throw new Error(`Pass the path to the .p8 key. ${USAGE}`);
  const secret = createAppleClientSecret({
    teamId: env.APPLE_TEAM_ID ?? "",
    keyId: env.APPLE_KEY_ID ?? "",
    clientId: env.APPLE_CLIENT_ID ?? "",
    privateKeyPem: readKey(keyPath),
    ttlSeconds: args.days === undefined ? undefined : args.days * DAY_S,
    now,
  });
  return [
    secret.token,
    "",
    `Expires ${secret.expiresAt.toISOString()} (${isoDate(secret.expiresAt)}). Check it (docs/setup/railway.md, "Apple client secret"), set it as APPLE_CLIENT_SECRET on Railway, then redeploy.`,
    `Set a calendar reminder for ${isoDate(secret.remindAt)} to rotate it before then: Apple's code flow and token refresh refuse an expired secret (the iOS idToken sign-in never sends it).`,
  ];
}

async function main() {
  await import("dotenv/config");
  for (const line of run(process.argv.slice(2), process.env)) console.log(line);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  });
}
