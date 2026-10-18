// The template Build starts from (web BuildPrompt's `picked` and `mode`), shared by the Build screen and the preview
// sheet stacked over it: the sheet's "Use This Template" and "Customise" pick it here and close. "choose" offers
// Create App and Customise; "customise" opens the prompt. Cleared when Build closes, so each visit starts afresh.
import { create } from "zustand";

/** A template Build can start from: what the screen shows of it before its spec is read. */
export type TemplateChoice = { slug: string; name: string; icon: string | null };

export type PickMode = "choose" | "customise";

type BuildPick = {
  picked: TemplateChoice | null;
  mode: PickMode;
  choose: (t: TemplateChoice, mode: PickMode) => void;
  unpick: () => void;
};

export const useBuildPick = create<BuildPick>()((set) => ({
  picked: null,
  mode: "choose",
  choose: (picked, mode) => set({ picked, mode }),
  unpick: () => set({ picked: null, mode: "choose" }),
}));
