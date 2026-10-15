/**
 * The models the app builder can run on, picked next to the prompt bar: Qwen's own and the third-party models
 * Model Studio (Qwen Cloud) hosts on the same key. Pure data, so the server (validating the choice, per-model
 * request settings), the web picker and the Expo app's picker share one list.
 *
 * Every model here was checked on this key to call tools, which the build chat needs, and to answer in JSON mode.
 * `thinking`: the model only runs with thinking on (Model Studio rejects enable_thinking=false for it), so it is
 * sent with thinking and given longer to answer; every other model runs with thinking off, for speed.
 * `fixedTemperature`: the model rejects any temperature, so none is sent.
 * Left out: glm-5.3-prime (malformed JSON in JSON mode); qwen3.8-2.4t-a95b (thinking only, and 173 s for one small
 * tool call, past what a build turn allows).
 */
export const BUILD_MODELS = [
  { id: "qwen3.8-max", label: "Qwen3.8 Max", provider: "Qwen", note: "Best all-round" },
  { id: "qwen3.7-max", label: "Qwen3.7 Max", provider: "Qwen", note: "Previous flagship" },
  { id: "qwen3.8-flash", label: "Qwen3.8 Flash", provider: "Qwen", note: "Fastest" },
  { id: "qwen3.8-27b", label: "Qwen3.8 27B", provider: "Qwen", note: "Open weights" },
  { id: "qwen3-coder-plus", label: "Qwen3 Coder Plus", provider: "Qwen Coder", note: "Strong at structure" },
  { id: "qwen3-coder-480b-a35b-instruct", label: "Qwen3 Coder 480B", provider: "Qwen Coder", note: "Largest coder" },
  { id: "qwen3-coder-next", label: "Qwen3 Coder Next", provider: "Qwen Coder", note: "Newer coder" },
  { id: "qwen3-coder-flash", label: "Qwen3 Coder Flash", provider: "Qwen Coder", note: "Fast coder" },
  { id: "glm-5.3", label: "GLM-5.3", provider: "GLM", note: "Reasons first", thinking: true },
  { id: "glm-5.2", label: "GLM-5.2", provider: "GLM", note: "Strong at code" },
  { id: "deepseek-v4-pro", label: "DeepSeek V4 Pro", provider: "DeepSeek", note: "Strong reasoning" },
  { id: "deepseek-v4.1-flash", label: "DeepSeek V4.1 Flash", provider: "DeepSeek", note: "Fast" },
  { id: "kimi-k3", label: "Kimi K3", provider: "Kimi", note: "Strong reasoning", fixedTemperature: true },
  { id: "kimi-k2.7-code", label: "Kimi K2.7 Code", provider: "Kimi", note: "Built for code" },
] as const satisfies readonly {
  id: string;
  label: string;
  provider: string;
  note: string;
  thinking?: boolean;
  fixedTemperature?: boolean;
}[];

export type BuildModel = (typeof BUILD_MODELS)[number];
export type BuildModelId = BuildModel["id"];

export function isBuildModel(id: unknown): id is BuildModelId {
  return BUILD_MODELS.some((m) => m.id === id);
}

/** A model's name: its label when this list knows it, else its id (a model added on the server after this release). */
export function modelLabel(id: string): string {
  return BUILD_MODELS.find((m) => m.id === id)?.label ?? id;
}

/** The models with these ids that this list knows, in its order (the picker's); ids it does not know are left out. */
export function offeredModels(ids: Iterable<string>): BuildModel[] {
  const on = new Set(ids);
  return BUILD_MODELS.filter((m) => on.has(m.id));
}

/**
 * The builder models an admin has switched on ("Show in app builder"), in this list's order, and the one a build
 * without a model uses; null when none is on. Which are on lives in the database: src/lib/ai/build-models.ts.
 */
export type BuildModelOffer = { models: BuildModelId[]; default: BuildModelId | null };

type Flags = { thinking?: boolean; fixedTemperature?: boolean };
const byId = new Map<string, Flags>(
  BUILD_MODELS.map((m): [string, Flags] => [
    m.id,
    { thinking: "thinking" in m && m.thinking, fixedTemperature: "fixedTemperature" in m && m.fixedTemperature },
  ]),
);

/** Whether Model Studio only runs this model with thinking on. */
export const needsThinking = (id: string) => !!byId.get(id)?.thinking;
/** Whether the model rejects a temperature setting. */
export const fixedTemperature = (id: string) => !!byId.get(id)?.fixedTemperature;

/**
 * Model Studio's free quota for new users: 1,000,000 tokens (input + output) per model, for 90 days.
 * Model Studio has no API for the remaining quota, so the app counts its own usage (src/lib/ai/usage.ts).
 * Third-party models (GLM, DeepSeek, Kimi) may carry a different free quota, or none; the console is the truth.
 */
export const FREE_QUOTA_TOKENS = 1_000_000;

/** One model's quota as the picker shows it. `left` is the share still free, 0 to 1. */
export type ModelQuota = { id: string; used: number; left: number; exhausted: boolean };

/** How a quota reads: plenty left, under half, under a fifth. */
export type QuotaTone = "ok" | "warn" | "bad";

/** Green while most is left, amber below half, red below a fifth. */
export function quotaTone(left: number): QuotaTone {
  return left >= 0.5 ? "ok" : left >= 0.2 ? "warn" : "bad";
}

/**
 * The share left with one decimal, as Model Studio's console shows it (10.2%); 100% only while nothing is used, 0% only
 * once used up.
 */
export function quotaPercent(left: number): string {
  return left >= 1 ? "100%" : left <= 0 ? "0%" : `${(Math.floor(left * 1000 + 1e-6) / 10).toFixed(1)}%`;
}

/** A token count in short: 1.25M, 640k, 900. */
export function tokenCount(n: number): string {
  return n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(2)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n);
}

/** The line under a model in a picker: its note, "slower" for a thinking model, and its quota when counted. */
export function modelNote(model: BuildModel, quota: ModelQuota | undefined): string {
  const slow = "thinking" in model && model.thinking ? " · slower" : "";
  const used = quota
    ? quota.exhausted
      ? " · used up"
      : ` · ${tokenCount(quota.used)} of ${tokenCount(FREE_QUOTA_TOKENS)} used`
    : "";
  return `${model.note}${slow}${used}`;
}
