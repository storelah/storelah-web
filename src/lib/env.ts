import { createHmac } from "node:crypto";

/**
 * Typed access to environment variables. Every external dependency the demo
 * needs is declared here, so a missing key fails loudly at first use with a
 * message naming the variable, instead of a cryptic error deep in a request.
 */
function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}. Copy .env.example to .env and fill it in.`);
  return value;
}

function optional(name: string, fallback: string): string {
  return process.env[name] || fallback;
}

/** A whole number >= 0 from the environment, else `fallback` (unset, empty or not a whole number). */
function count(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return process.env[name] && Number.isInteger(n) && n >= 0 ? n : fallback;
}

/** Readable without any secrets, so pages can show which model builds apps. */
function generateModelName() {
  return optional("QWEN_MODEL_GENERATE", "qwen3.8-max");
}

/**
 * Capture speech-to-text is xAI grok on OpenRouter (decision 2026-10-14). OpenRouter retired grok-stt-1.0 on
 * 2026-11-15 ("No endpoints found", every request a 404) for its successor grok-stt-2.0, same price and request.
 */
const STT_DEFAULT_MODEL = "x-ai/grok-stt-2.0";
/** xAI models OpenRouter no longer serves: a deploy that still names one gets the default, not a dead model. */
const STT_RETIRED = new Set(["x-ai/grok-stt-1.0"]);
let sttModelWarned = false;
function sttModel(): string {
  const model = optional("OPENROUTER_STT_MODEL", STT_DEFAULT_MODEL);
  if (model.startsWith("x-ai/") && !STT_RETIRED.has(model)) return model;
  if (!sttModelWarned) {
    sttModelWarned = true;
    const why = STT_RETIRED.has(model) ? "is retired on OpenRouter" : "is not an xAI model";
    console.warn(`[env] OPENROUTER_STT_MODEL ${model} ${why}; using ${STT_DEFAULT_MODEL}. Unset OPENROUTER_STT_MODEL (and STT_ROUTE, QWEN_ASR_MODEL).`);
  }
  return STT_DEFAULT_MODEL;
}

/** On unless OPENROUTER_STT_KEYTERMS=false (src/lib/ai/asr.ts sends the hint on the first request only). */
function sttKeyterms(): boolean {
  return process.env.OPENROUTER_STT_KEYTERMS !== "false";
}

export const env = {
  generateModelName,

  /**
   * The app's connection: through PgBouncer (transaction pooling) when one is in front of Postgres, else Postgres
   * itself. Everything on it must keep session state inside a transaction (withTenant does: set_config(..., true),
   * SET LOCAL ROLE).
   */
  databaseUrl: () => required("DATABASE_URL"),

  /**
   * Straight to Postgres, bypassing PgBouncer, for what needs a real session: migrations (drizzle-kit, payload
   * migrate), Payload (connects with `-c role=payload_cms`) and the admin read-only pool (`-c
   * default_transaction_read_only=on`). Startup options like these do not survive transaction pooling. Unset: the same
   * as DATABASE_URL (no pooler).
   */
  databaseDirectUrl: () => process.env.DATABASE_DIRECT_URL || required("DATABASE_URL"),

  /**
   * Connections per process in the app pool (DB_POOL_MAX, default 10). One process serves the pages, the API and up to
   * CAPTURE_JOB_CONCURRENCY capture jobs (each holding a connection per transaction), so 5 left a request queueing
   * behind them. Behind PgBouncer the excess is queued there and Postgres only sees its own default_pool_size; straight
   * to Postgres, keep replicas × this well under max_connections (100 by default).
   */
  dbPoolMax: () => {
    const n = Number(process.env.DB_POOL_MAX);
    return Number.isInteger(n) && n > 0 ? n : 10;
  },

  s3: () => ({
    endpoint: required("S3_ENDPOINT"),
    publicEndpoint: optional("S3_PUBLIC_ENDPOINT", process.env.S3_ENDPOINT ?? ""),
    region: optional("S3_REGION", "us-east-1"),
    accessKeyId: required("S3_ACCESS_KEY_ID"),
    secretAccessKey: required("S3_SECRET_ACCESS_KEY"),
    bucket: required("S3_BUCKET"),
    forcePathStyle: optional("S3_FORCE_PATH_STYLE", "true") === "true",
  }),

  dashscope: () => ({
    apiKey: required("DASHSCOPE_API_KEY"),
    baseUrl: optional("DASHSCOPE_BASE_URL", "https://dashscope-intl.aliyuncs.com").replace(/\/$/, ""),
    generateModel: generateModelName(),
    extractModel: optional("QWEN_MODEL_EXTRACT", "qwen3.8-flash"),
  }),

  /**
   * Capture speech-to-text: OpenRouter's POST /api/v1/audio/transcriptions with OPENROUTER_STT_MODEL (default
   * x-ai/grok-stt-2.0). There is no other route (Qwen3-ASR is never used for captures): without OPENROUTER_API_KEY
   * a voice capture cannot be transcribed, and its job fails after its retries with the missing-variable error.
   * The tenant's key terms go as xAI key terms unless OPENROUTER_STT_KEYTERMS=false (sttKeyterms below).
   * Only an xAI model (x-ai/...) is honoured: anything else, such as a leftover microsoft/mai-transcribe-2 from the old
   * .env.production.example, is replaced by the default with a warning (MAI's ~5 s answers would time out every
   * attempt under the capture's hedging policy). A retired xAI model (x-ai/grok-stt-1.0) is replaced the same way.
   */
  stt: (): { apiKey: string; model: string; keyterms: boolean } => ({
    apiKey: required("OPENROUTER_API_KEY"),
    model: sttModel(),
    keyterms: sttKeyterms(),
  }),

  /**
   * Capture speech-to-text sends the tenant's key terms (src/lib/ingest/keyterms.ts) as xAI key terms, on the first
   * request only; OPENROUTER_STT_KEYTERMS=false turns that off. Readable without the API key, so the pipeline can
   * decide whether to wait for the names before it transcribes.
   */
  sttKeyterms,

  /** The capture speech-to-text model with the xAI-only rule applied (see stt above); readable without the API key. */
  sttModel,

  /**
   * Jev (TypeSafe AI) reachable two ways, picked from whichever key is present:
   *  - "typesafe": a TypeSafe key (TYPESAFE_AI_API_KEY; the older TYPESAFE_API_KEY still works), model "jev-latest"
   *  - "gateway":  a Vercel AI Gateway key (AI_GATEWAY_API_KEY) or a Vercel OIDC token, model "typesafe-ai/jev"
   * JEV_ROUTE forces one; JEV_MODEL overrides the model id. Neither key: the Qwen fallback answers the same questions.
   */
  jev: (): { route: "typesafe"; apiKey: string; model: string } | { route: "gateway"; apiKey?: string; model: string } | null => {
    const force = process.env.JEV_ROUTE;
    const isVercelKey = (k?: string) => !!k && k.startsWith("vck_");
    // A Vercel AI Gateway key (vck_...) is routed through the gateway whichever variable it was put in.
    const keys = [process.env.TYPESAFE_AI_API_KEY, process.env.TYPESAFE_API_KEY, process.env.AI_GATEWAY_API_KEY].filter((k): k is string => !!k);
    const typesafeKey = keys.find((k) => !isVercelKey(k));
    const gatewayKey = keys.find(isVercelKey);
    const gatewayOidc = process.env.VERCEL_OIDC_TOKEN;
    const model = process.env.JEV_MODEL;
    if (force !== "gateway" && typesafeKey) return { route: "typesafe", apiKey: typesafeKey, model: model && !model.includes("/") ? model : "jev-latest" };
    if (force !== "typesafe" && (gatewayKey || gatewayOidc)) {
      // The gateway knows Jev as "typesafe-ai/jev"; TypeSafe's own aliases (jev-latest, jev-1.13.0) do not exist there.
      const id = model && model.includes("/") ? model : "typesafe-ai/jev";
      return { route: "gateway", apiKey: gatewayKey, model: id };
    }
    return null;
  },

  auth: () => ({
    secret: required("BETTER_AUTH_SECRET"),
    // On Railway the service's public domain is injected, so BETTER_AUTH_URL may be left unset there.
    baseUrl: process.env.BETTER_AUTH_URL || (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : required("BETTER_AUTH_URL")),
    /** Optional so the public page still renders without them; sign-in fails until both are set. */
    google: process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET ? { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET } : null,
    /**
     * Sign in with Apple for the iOS app (native idToken). Optional: off until both are set. APPLE_CLIENT_SECRET is a
     * JWT signed with the Apple key; it expires (at most 6 months), so it is regenerated, not set once.
     */
    apple: process.env.APPLE_CLIENT_ID && process.env.APPLE_CLIENT_SECRET ? { clientId: process.env.APPLE_CLIENT_ID, clientSecret: process.env.APPLE_CLIENT_SECRET } : null,
    /** Extra origins the mobile dev build calls from (exact exp:// URLs), comma-separated. Ignored in production. */
    mobileDevOrigins:
      process.env.NODE_ENV === "production"
        ? []
        : (process.env.MOBILE_DEV_ORIGINS ?? "")
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
  }),

  /**
   * Payload's own signing secret. PAYLOAD_SECRET when set; otherwise derived from BETTER_AUTH_SECRET for a purpose of its
   * own, so a deploy needs no new variable and the two secrets are still never the same value.
   */
  payloadSecret: () => process.env.PAYLOAD_SECRET || createHmac("sha256", required("BETTER_AUTH_SECRET")).update("storelah:payload:v1").digest("hex"),

  /**
   * The pre-release code (6 digits, PRERELEASE_CODE_LENGTH in src/lib/prerelease.ts): entered on the landing page by
   * holding the wordmark (src/components/landing/HoldUnlock.tsx), at every sign-in while the gate is on.
   */
  prereleaseCode: () => required("PRERELEASE_CODE"),

  /**
   * The pre-release gate: on unless PRERELEASE_GATE=off. While on, only a signed-in user who entered PRERELEASE_CODE
   * sees any app page (the rest are sent to the landing page). The code box is then the only sign-in, so a member whose
   * session ended enters the current code again. Off, signing in is enough ("Log in" on the landing page, shown only then).
   */
  prereleaseGate: () => process.env.PRERELEASE_GATE?.trim().toLowerCase() !== "off",

  /**
   * Request limits (src/lib/rate-limit.ts). Two layers:
   *  - burst, per action and minute (internal, against scripts and stuck clients), RATE_LIMIT_<ACTION>_PER_MINUTE:
   *    `capture` covers recordings, typed entries and confirming a held entry; `build` the Build chat; `generate`
   *    one-shot app builds; `design` designed views; `voice` voice-session tokens; `mcp` every request an AI client
   *    makes to /mcp (per user, no weekly quota); `register` an AI client registering itself and `discover` the first
   *    sight of a metadata-document client (both per IP address, no weekly quota; RATE_LIMIT_REGISTER_PER_MINUTE,
   *    RATE_LIMIT_CLIENT_DISCOVERY_PER_MINUTE).
   *  - the weekly quota the person sees on Settings, per kind of work, from Monday 00:00 Kuala Lumpur time: Build
   *    (build chat turns, app builds, view designs) and Ingest (entries, confirmations, voice sessions).
   *    QUOTA_BUILD_PER_WEEK, QUOTA_INGEST_PER_WEEK.
   * 0 switches a limit off.
   */
  rateLimits: () => ({
    capture: count("RATE_LIMIT_CAPTURE_PER_MINUTE", 30),
    build: count("RATE_LIMIT_BUILD_PER_MINUTE", 10),
    generate: count("RATE_LIMIT_GENERATE_PER_MINUTE", 10),
    design: count("RATE_LIMIT_DESIGN_PER_MINUTE", 10),
    voice: count("RATE_LIMIT_VOICE_PER_MINUTE", 3),
    mcp: count("RATE_LIMIT_MCP_PER_MINUTE", 120),
    register: count("RATE_LIMIT_REGISTER_PER_MINUTE", 10),
    discover: count("RATE_LIMIT_CLIENT_DISCOVERY_PER_MINUTE", 10),
  }),
  quotas: () => ({
    build: count("QUOTA_BUILD_PER_WEEK", 200),
    ingest: count("QUOTA_INGEST_PER_WEEK", 1000),
  }),

  /** Lifetime of a voice-session token (LiveKit): the time the browser has to join with it. VOICE_TOKEN_TTL, default 5m. */
  voiceTokenTtl: () => optional("VOICE_TOKEN_TTL", "5m"),

  /**
   * Browser origins (hostnames) besides the app's own that may call /mcp, comma-separated (MCP_ALLOWED_ORIGINS). AI
   * clients call from servers or terminals and send no Origin; a browser-based client (the MCP Inspector's web UI)
   * sends one, and the MCP spec requires refusing origins not allowed. Default: none.
   */
  mcpAllowedOrigins: () =>
    (process.env.MCP_ALLOWED_ORIGINS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),

  /**
   * The app's public origin, for absolute links in emails and the MCP endpoint's URL: BETTER_AUTH_URL, else Railway's
   * public domain (as auth and the marketing layout derive it), else localhost. Never throws.
   */
  publicBaseUrl: () =>
    (process.env.BETTER_AUTH_URL || (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : "http://localhost:3000")).replace(/\/$/, ""),

  /**
   * The waitlist's confirmation email, sent through Resend. RESEND_API_KEY unset: nothing is sent (local dev), the
   * signup still works. The From address must be on a domain verified in Resend.
   */
  waitlistEmail: () => ({
    resendApiKey: process.env.RESEND_API_KEY || null,
    from: optional("WAITLIST_FROM_EMAIL", "storelah <team@storelah.com>"),
    replyTo: optional("WAITLIST_REPLY_TO", "team@storelah.com"),
  }),
};
