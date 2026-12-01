// The entries whose preview is open with its own change layer (ChangeByVoice.tsx ChangeByVoiceLayer): a change of one
// of them has its capture card drawn inside that sheet, so the dock's overlay leaves the card out (Dock.tsx DockOverlay)
// and its haptic, its announcement and its dismiss run once. Counted, so two layers of one entry never drop it early.
//
// While such a change records, its voice is the preview's too (usePreviewOwnsVoice): the words, the waveform and "Tap
// to send" are drawn once, by that layer, over the preview's Modal, and neither the dock's overlay nor Home's band draws
// them under it; the veil stands in for the preview's dim (Veil.tsx), on Home's app pages too.
import { useEffect } from "react";
import { create } from "zustand";

import { useDockStore } from "@/store/dock";
import { useDockTargetStore } from "@/store/dock-target";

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

/**
 * The dock records a change of an entry whose preview is open with its change layer: that layer draws the recording's
 * voice (and forwards a tap on the dock's mic), and nothing else does.
 */
export function usePreviewOwnsVoice(): boolean {
  const recording = useDockStore((s) => s.phase === "recording");
  const changing = useDockTargetStore((s) => s.changing);
  const open = useAimedPreviews((s) => (changing ? (s.open[changing] ?? 0) > 0 : false));
  return recording && open;
}
