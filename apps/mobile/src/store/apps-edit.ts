// Whether the apps grid is in edit mode, for the tab shell: the floating tab bar steps aside while the grid shakes,
// and the trash bar takes its place at the bottom (web: the trash bar covers the record dock). The grid owns the
// state (features/apps/EditMode.ts); this only mirrors `editing` out to the shell.
import { create } from "zustand";

type AppsEdit = { editing: boolean; setEditing: (editing: boolean) => void };

export const useAppsEdit = create<AppsEdit>((set) => ({
  editing: false,
  setEditing: (editing) => set((s) => (s.editing === editing ? s : { editing })),
}));
