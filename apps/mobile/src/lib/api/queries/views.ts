// Designed views (web DesignViewBox.tsx + ViewPreview.tsx): POST /api/apps/:slug/views/design composes a view from the
// fixed block vocabulary on the existing backend (its own model, nothing saved) and answers with a preview drawn from
// example or real data; POST /api/apps/:slug/views saves it to the app's Overview.
import { useMutation, useQueryClient } from "@tanstack/react-query";

import type { RequestOf, ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";
import type { CustomResult } from "@storelah/shared/records/component-data";
import type { CustomConfig } from "@storelah/shared/registry/custom";

import type { Collection } from "@/renderer/views/view";

import { apiPost } from "../client";
import { qk } from "./keys";

/**
 * A designed view as the design route answers it, its JSON fields read as what the server put in them: the config it
 * validated against the custom schema, every query's result, and the collection the view reads.
 */
export type DesignedView = Omit<ResponseOf<"designView">, "config" | "preview" | "collection" | "kind"> & {
  /** "blocks" today; a saved build chat may still hold the retired "code" kind, which can no longer be drawn. */
  kind: string;
  config: CustomConfig;
  preview: Record<string, CustomResult>;
  collection: Pick<Collection, "key" | "label" | "fields">;
};

/** POST /api/apps/:slug/views/design {request}: a view to preview. Nothing is saved; 429 past the design limits. */
export function useDesignView(slug: string) {
  return useMutation({
    mutationFn: (request: string) =>
      apiPost<DesignedView>(routes.designView(slug), { request } satisfies RequestOf<"designView">),
  });
}

/** POST /api/apps/:slug/views {title, config}: adds the view to the Overview; the app's bundle and data refetch. */
export function useSaveView(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (view: Pick<DesignedView, "title" | "config">) =>
      apiPost<ResponseOf<"saveView">>(routes.views(slug), {
        title: view.title,
        config: view.config,
      } satisfies RequestOf<"saveView">),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.app(slug) }),
  });
}
