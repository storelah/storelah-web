// The entries whose preview is open with its own change layer (ChangeByVoice.tsx ChangeByVoiceLayer): a change of one
// of them has its capture card drawn inside that sheet, so the dock's overlay leaves the card out (Dock.tsx DockOverlay)
// and its haptic, its announcement and its dismiss run once. Counted, so two layers of one entry never drop it early.
import { useEffect } from "react";
import { create } from "zustand";

type AimedPreviews = {
  /** recordId → how many of its change layers are mounted. */
  open: Readonly<Record<string, number>>;
  add: (recordId: string) => void;
  remove: (recordId: string) => void;
};

export const useAimedPreviews = create<AimedPreviews>()((set) => ({
  open: {},
  add: (recordId) => set((s) => ({ open: { ...s.open, [recordId]: (s.open[recordId] ?? 0) + 1 } })),
  remove: (recordId) =>
    set((s) => {
      const open = { ...s.open };
      const left = (open[recordId] ?? 0) - 1;
      if (left > 0) open[recordId] = left;
      else delete open[recordId];
      return { open };
    }),
}));

/** Marks `recordId`'s change layer as mounted for as long as the calling component is. */
export function useAimedPreview(recordId: string): void {
  useEffect(() => {
    const { add, remove } = useAimedPreviews.getState();
    add(recordId);
    return () => remove(recordId);
  }, [recordId]);
}
