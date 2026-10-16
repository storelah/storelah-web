import { useQuery } from "@tanstack/react-query";

import type { ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";

import { apiFetch } from "../client";
import { qk } from "./keys";

export type Models = ResponseOf<"models">;
export type ModelQuota = Models["quotas"][number];

/** GET /api/models: the builder models an admin switched on (picker order), the default (null: the picker hides), and
 *  each one's free quota left. Read fresh each time the picker mounts, as the web reloads it after each build. */
export function useModels() {
  return useQuery({
    queryKey: qk.models,
    queryFn: () => apiFetch<Models>(routes.models()),
    refetchOnMount: "always",
  });
}

/** The model a build sends (web ModelPicker): the saved choice while it is still switched on, else the default, else
 *  the first on offer; none when nothing is on (the builder then runs on the server's own default). A used-up model
 *  stays pickable: the server answers that build with its 429. */
export function pickModel(models: Models | undefined, saved: string | null | undefined): string | undefined {
  if (!models || models.models.length === 0) return undefined;
  if (saved && models.models.includes(saved)) return saved;
  return models.default && models.models.includes(models.default) ? models.default : models.models[0];
}

/** The quota line for one model, if the server counts it. */
export function quotaOf(models: Models | undefined, id: string): ModelQuota | undefined {
  return models?.quotas.find((q) => q.id === id);
}
