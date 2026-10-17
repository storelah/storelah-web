import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { describe, it } from "node:test";
import { APPLE_MAX_TTL_S, DEFAULT_TTL_S, createAppleClientSecret, run } from "../../scripts/apple-secret";

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const NOW = 1_790_000_000;
const base = { teamId: "TEAM123456", keyId: "KEY1234567", clientId: "com.storelah.app.signin", privateKeyPem: pem, now: NOW };

function decode(token: string) {
  const [h, p, s] = token.split(".");
  return {
    header: JSON.parse(Buffer.from(h, "base64url").toString()) as Record<string, unknown>,
    claims: JSON.parse(Buffer.from(p, "base64url").toString()) as Record<string, unknown>,
    signingInput: `${h}.${p}`,
    signature: Buffer.from(s, "base64url"),
  };
}

describe("createAppleClientSecret", () => {
  it("signs an ES256 JWT that verifies with the key's public half", () => {
    const { token } = createAppleClientSecret(base);
    assert.equal(token.split(".").length, 3);
    const { signingInput, signature } = decode(token);
    assert.equal(signature.length, 64, "raw r||s, not DER");
    assert.ok(verify("sha256", Buffer.from(signingInput), { key: publicKey, dsaEncoding: "ieee-p1363" }, signature));
  });

  it("carries Apple's header and claims, expiring 180 days out by default", () => {
    const secret = createAppleClientSecret(base);
    const { header, claims } = decode(secret.token);
    assert.deepEqual(header, { alg: "ES256", kid: "KEY1234567" });
    assert.deepEqual(claims, { iss: "TEAM123456", iat: NOW, exp: NOW + DEFAULT_TTL_S, aud: "https://appleid.apple.com", sub: "com.storelah.app.signin" });
    assert.equal(DEFAULT_TTL_S, 180 * 86_400);
    assert.equal(secret.expiresAt.getTime(), (NOW + DEFAULT_TTL_S) * 1000);
    assert.equal(secret.remindAt.getTime(), (NOW + 150 * 86_400) * 1000);
  });

  it("does not verify once the token is tampered with", () => {
    const { signature } = decode(createAppleClientSecret(base).token);
    const forged = decode(createAppleClientSecret({ ...base, clientId: "someone.else" }).token);
    assert.equal(verify("sha256", Buffer.from(forged.signingInput), { key: publicKey, dsaEncoding: "ieee-p1363" }, signature), false);
  });

  it("accepts exactly the 6-month ceiling and refuses anything longer", () => {
    assert.equal(decode(createAppleClientSecret({ ...base, ttlSeconds: APPLE_MAX_TTL_S }).token).claims.exp, NOW + APPLE_MAX_TTL_S);
    assert.throws(() => createAppleClientSecret({ ...base, ttlSeconds: APPLE_MAX_TTL_S + 1 }), /longer than 6 months/);
    assert.throws(() => createAppleClientSecret({ ...base, ttlSeconds: 0 }), /positive/);
  });

  it("refuses missing ids and keys that are not EC P-256", () => {
    assert.throws(() => createAppleClientSecret({ ...base, teamId: " " }), /APPLE_TEAM_ID/);
    assert.throws(() => createAppleClientSecret({ ...base, keyId: "" }), /APPLE_KEY_ID/);
    assert.throws(() => createAppleClientSecret({ ...base, clientId: "" }), /APPLE_CLIENT_ID/);
    const p384 = generateKeyPairSync("ec", { namedCurve: "secp384r1" }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    assert.throws(() => createAppleClientSecret({ ...base, privateKeyPem: p384 }), /P-256/);
    assert.throws(() => createAppleClientSecret({ ...base, privateKeyPem: "not a key" }), /not a readable private key/);
  });
});

describe("run (CLI)", () => {
  const env = { APPLE_TEAM_ID: base.teamId, APPLE_KEY_ID: base.keyId, APPLE_CLIENT_ID: base.clientId };
  const readKey = (path: string) => {
    assert.equal(path, "/keys/AuthKey.p8");
    return pem;
  };

  it("prints the JWT first, then its expiry and the reminder date", () => {
    const lines = run(["/keys/AuthKey.p8"], env, readKey, NOW);
    assert.equal(decode(lines[0]).claims.exp, NOW + DEFAULT_TTL_S);
    const expiry = new Date((NOW + DEFAULT_TTL_S) * 1000).toISOString();
    assert.ok(lines.some((l) => l.includes(expiry)));
    assert.ok(lines.some((l) => l.includes(new Date((NOW + 150 * 86_400) * 1000).toISOString().slice(0, 10))));
  });

  it("reads the key path from APPLE_KEY_PATH and honours --days up to the ceiling", () => {
    const lines = run(["--days", "30"], { ...env, APPLE_KEY_PATH: "/keys/AuthKey.p8" }, readKey, NOW);
    assert.equal(decode(lines[0]).claims.exp, NOW + 30 * 86_400);
    assert.throws(() => run(["/keys/AuthKey.p8", "--days", "183"], env, readKey, NOW), /longer than 6 months/);
  });

  it("explains what is missing", () => {
    assert.throws(() => run([], env, readKey, NOW), /path to the .p8/);
    assert.throws(() => run(["/keys/AuthKey.p8", "--days", "x"], env, readKey, NOW), /--days/);
    assert.throws(() => run(["/keys/AuthKey.p8", "--force"], env, readKey, NOW), /Unknown option/);
  });
});
