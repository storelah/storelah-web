// Settings is the hub (`poc.html` S.hubFrom, docs/design/expenses-template/README.md): Data's "+" and a locked table's
// pencil open the app's Settings, and the save that follows goes back to that Data table, its row tinted. This keeps
// where that errand began; Back (the page's, or a step's) ends it, and so does the gear.
import { create } from "zustand";

type From = { slug: string; table: string };

export const useSettingsHub = create<{
  from: From | null;
  /** Data's "+" or pencil, on `table` of app `slug`, opened Settings. */
  enter: (slug: string, table: string) => void;
  clear: () => void;
}>()((set) => ({
  from: null,
  enter: (slug, table) => set({ from: { slug, table } }),
  clear: () => set({ from: null }),
}));

/** Ends the errand Data's "+" started (a Back, the gear, leaving the app). */
export const leaveHub = () => useSettingsHub.getState().clear();

/**
 * The Data table a save on app `slug` goes back to, when its errand began on Data, and ends the errand; null when it
 * began in Settings, so the save stays there.
 */
export function takeHubReturn(slug: string): string | null {
  const { from, clear } = useSettingsHub.getState();
  if (!from || from.slug !== slug) return null;
  clear();
  return from.table;
}
