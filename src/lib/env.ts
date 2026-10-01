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

/** Readable without any secrets, so pages can show which model builds apps. */
function generateModelName() {
  return optional("QWEN_MODEL_GENERATE", "qwen3.8-max");
}

export const env = {
  generateModelName,

  databaseUrl: () => required("DATABASE_URL"),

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
    asrModel: optional("QWEN_ASR_MODEL", "qwen3-asr-flash"),
  }),

  /** Jev is optional: when the key is absent the pipeline falls back to a Qwen classification call. */
  jev: () => {
    const apiKey = process.env.TYPESAFE_API_KEY;
    return apiKey ? { apiKey, model: optional("JEV_MODEL", "jev-latest") } : null;
  },

  auth: () => ({
    secret: required("BETTER_AUTH_SECRET"),
    // On Railway the service's public domain is injected, so BETTER_AUTH_URL may be left unset there.
    baseUrl: process.env.BETTER_AUTH_URL || (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : required("BETTER_AUTH_URL")),
    /** Optional so the public page still renders without them; sign-in fails until both are set. */
    google: process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET ? { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET } : null,
  }),

  /** Code a signed-in user must enter once before using the app during the pre-release. */
  prereleaseCode: () => required("PRERELEASE_CODE"),

  captureAutosaveThreshold: () => Number(optional("CAPTURE_AUTOSAVE_THRESHOLD", "0.8")),
};
