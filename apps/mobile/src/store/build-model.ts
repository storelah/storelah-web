// The model the builder runs on, picked beside the Build prompt (web ModelPicker + BuildPrompt's MODEL_KEY): kept in kv
// as `storelah:buildModel` so it survives a restart. The model a build sends is the saved one while an admin still
// offers it, else the server's default, else the first on offer (pickModel); a saved pick that is no longer offered is
// forgotten without a word, as on the web, so the picker shows the default and the request names it.
import { useEffect } from "react";
import { create } from "zustand";

import { pickModel, useModels, type Models } from "@/lib/api/queries/models";
import { kv } from "@/lib/kv";

type BuildModelStore = {
  /** The model last picked on this device; null before the first pick or once forgotten. */
  saved: string | null;
  pick: (id: string) => void;
  forget: () => void;
};

export const useBuildModelStore = create<BuildModelStore>()((set) => ({
  saved: kv.get("storelah:buildModel"),
  pick: (id) => {
    kv.set("storelah:buildModel", id);
    set({ saved: id });
  },
  forget: () => {
    kv.remove("storelah:buildModel");
    set({ saved: null });
  },
}));

/** Whether a saved pick is stale: the offer has loaded and no longer lists it. */
export function isStale(models: Models | undefined, saved: string | null): boolean {
  return !!models && !!saved && !models.models.includes(saved);
}

/**
 * The picker's figures and the model a build sends now: undefined while the offer loads and when none is offered
 * (the picker then hides, and the server builds on its own default).
 */
export function useBuildModel() {
  const query = useModels();
  const saved = useBuildModelStore((s) => s.saved);
  const forget = useBuildModelStore((s) => s.forget);
  const stale = isStale(query.data, saved);
  useEffect(() => {
    if (stale) forget();
  }, [stale, forget]);
  return { query, models: query.data, model: pickModel(query.data, saved) };
}
