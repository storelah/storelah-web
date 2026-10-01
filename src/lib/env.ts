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

export const env = {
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
    generateModel: optional("QWEN_MODEL_GENERATE", "qwen3.8-max"),
    extractModel: optional("QWEN_MODEL_EXTRACT", "qwen3.8-flash"),
    asrModel: optional("QWEN_ASR_MODEL", "qwen3-asr-flash"),
  }),

  /** Jev is optional: when the key is absent the pipeline falls back to a Qwen classification call. */
  jev: () => {
    const apiKey = process.env.TYPESAFE_API_KEY;
    return apiKey ? { apiKey, model: optional("JEV_MODEL", "jev-latest") } : null;
  },

  captureAutosaveThreshold: () => Number(optional("CAPTURE_AUTOSAVE_THRESHOLD", "0.8")),
};
