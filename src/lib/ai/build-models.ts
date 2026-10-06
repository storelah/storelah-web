/**
 * Which builder models an admin has switched on ("Show in app builder" in /admin/collections/ai-models), and the
 * rules that turn a requested model into the one a build runs on. Server only.
 *
 * BUILD_MODELS (models.ts) stays the source of what each model can do (thinking, coder, temperature, labels); the
 * `build_enabled` flag on payload.ai_models only says whether people may build with it. Only ids in BUILD_MODELS can
 * be switched on (the collection refuses the rest), and a row switched on for an id no longer in BUILD_MODELS is
 * ignored here.
 *
 * Rules (resolveBuildModel):
 *  - no model in the request: the default, which is the env generate model (QWEN_MODEL_GENERATE) when it is
 *    switched on, else the first switched-on model in BUILD_MODELS order;
 *  - a switched-on model: used as is;
 *  - any other model (switched off, unknown, not a string): refused, 400 with a message naming it;
 *  - nothing switched on at all: the builder still works on the env defaults (generate and code models), the picker
 *    hides itself, and a request naming a model is refused like any other model that is off.
 *
 * The enabled list is read through the app's owner connection (Payload's role cannot be used by the app) and cached
 * for ENABLED_TTL_MS; the collection's afterChange / afterDelete hooks call invalidateBuildModels(), so a toggle
 * saved in the admin applies to the next request in this process. Other processes see it within the TTL.
 */
import { env } from "@/lib/env";
import { BUILD_MODELS, isBuildModel, type BuildModelId, type BuildModelOffer } from "./models";

const ENABLED_TTL_MS = 30_000;

type Loader = () => Promise<string[]>;
type State = { ids: BuildModelId[] | null; at: number; loader: Loader | null };

/** On globalThis, so a dev hot reload, and Payload's copy of this module, share one cache. */
const g = globalThis as unknown as { buildModelsCache?: State };
const state: State = (g.buildModelsCache ??= { ids: null, at: 0, loader: null });

/** The model ids switched on in payload.ai_models, as stored (any order, possibly ids BUILD_MODELS no longer has). */
async function readEnabled(): Promise<string[]> {
  // Imported here so this module (and the pure rules below) load without a database, e.g. in tests.
  const [{ eq }, { db }, { aiModels }] = await Promise.all([import("drizzle-orm"), import("@/lib/db/client"), import("@/lib/db/payload-tables")]);
  const rows = await db.select({ modelId: aiModels.modelId }).from(aiModels).where(eq(aiModels.buildEnabled, true));
  return rows.map((r) => r.modelId);
}

/** The switched-on ids that BUILD_MODELS knows, in BUILD_MODELS order (the picker's order). */
export function orderEnabled(ids: Iterable<string>): BuildModelId[] {
  const on = new Set(ids);
  return BUILD_MODELS.filter((m) => on.has(m.id)).map((m) => m.id);
}

/** The models people may build with now, in picker order. Cached; a failed read keeps the last list when there is one. */
export async function enabledBuildModels(): Promise<BuildModelId[]> {
  if (state.ids && Date.now() - state.at <= ENABLED_TTL_MS) return state.ids;
  try {
    state.ids = orderEnabled(await (state.loader ?? readEnabled)());
    state.at = Date.now();
  } catch (e) {
    if (!state.ids) throw e;
    console.warn(`build models: reading the enabled list failed, keeping the last one (${e instanceof Error ? e.message : String(e)})`);
  }
  return state.ids;
}

/**
 * The default model for model calls made outside a picked build (one-click generate, view design and repair): the same
 * rule as a request without a model, read synchronously from the cached list. A stale list is used and refreshed in the
 * background; before the first read it is undefined (the env defaults), which routes avoid by awaiting
 * enabledBuildModels() first.
 */
export function currentDefaultBuildModel(): BuildModelId | undefined {
  if (!state.ids) return undefined;
  if (Date.now() - state.at > ENABLED_TTL_MS) void enabledBuildModels().catch(() => {});
  return defaultBuildModel(state.ids, env.generateModelName());
}

/**
 * The coder for coded views when none was picked: the env code model (QWEN_MODEL_CODE) unless an admin switched it off
 * for the builder, then the first switched-on coder; undefined (the env model) when the list is not loaded or no coder is on.
 */
export function currentDefaultCoder(envCode: string, isCoder: (id: string) => boolean): BuildModelId | undefined {
  if (!state.ids || !isBuildModel(envCode) || state.ids.includes(envCode)) return undefined;
  return state.ids.find(isCoder);
}

/** Forgets the cached list, so an admin's toggle applies to the next request. */
export function invalidateBuildModels() {
  state.at = 0;
}

/** Test seam: read the enabled ids from `loader` instead of the database (null restores it). Clears the cache. */
export function setBuildModelsLoader(loader: Loader | null) {
  state.loader = loader;
  state.ids = null;
  state.at = 0;
}

/** The model a request without one builds on: the env default when switched on, else the first one on; none when nothing is on. */
export function defaultBuildModel(enabled: readonly BuildModelId[], envDefault: string): BuildModelId | undefined {
  return isBuildModel(envDefault) && enabled.includes(envDefault) ? envDefault : enabled[0];
}

export type BuildModelChoice =
  /** `model` undefined: run on the env defaults (nothing is switched on). */
  | { ok: true; model: BuildModelId | undefined }
  | { ok: false; error: string };

/** Applies the rules in the file comment to a requested model. Pure. */
export function resolveBuildModel(requested: unknown, enabled: readonly BuildModelId[], envDefault: string): BuildModelChoice {
  if (requested === undefined || requested === null || requested === "") return { ok: true, model: defaultBuildModel(enabled, envDefault) };
  if (isBuildModel(requested) && enabled.includes(requested)) return { ok: true, model: requested };
  const name = typeof requested === "string" ? (BUILD_MODELS.find((m) => m.id === requested)?.label ?? requested) : "That model";
  return { ok: false, error: `${name} is not available for building apps. Pick another model and send again.` };
}

/** resolveBuildModel against the current enabled list and env default. */
export async function chooseBuildModel(requested: unknown): Promise<BuildModelChoice> {
  return resolveBuildModel(requested, await enabledBuildModels(), env.generateModelName());
}

/** What the picker offers: the switched-on models and the one a request without a model would use (null: none on). */
export async function buildModelOptions(): Promise<BuildModelOffer> {
  const models = await enabledBuildModels();
  return { models, default: defaultBuildModel(models, env.generateModelName()) ?? null };
}
