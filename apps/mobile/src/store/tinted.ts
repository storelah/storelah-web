// Rows just saved here (docs/architecture/template-foundation.md, "Fixed behaviour"): a save or a command says which rows
// it touched, and they stay tinted on Data and Home until the next launch. Only in memory, so a launch clears them.
import { create } from "zustand";

type Tinted = { ids: ReadonlySet<string>; add: (ids: readonly string[]) => void };

const useTinted = create<Tinted>()((set) => ({
  ids: new Set(),
  add: (ids) => set((s) => ({ ids: new Set([...s.ids, ...ids]) })),
}));

export const tintRows = (ids: readonly string[]) => {
  if (ids.length) useTinted.getState().add(ids);
};

export const useRowTinted = (id: string) => useTinted((s) => s.ids.has(id));
