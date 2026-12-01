// What a change says as she lands back on the app (board `.toast`): one line in the one toast look (ui/Toast.tsx
// ToastPill, 12 corners) over the bar, for 2.2 s, or 4 s when it offers Undo.
import { useEffect } from "react";
import { AccessibilityInfo, StyleSheet } from "react-native";
import { create } from "zustand";

import { ToastPill } from "@/ui/Toast";

const TOAST_MS = 2200;
export const UNDO_MS = 4000;

export const useFlowToast = create<{
  message: string | null;
  undo: (() => void) | null;
  say: (message: string, undo?: () => void) => void;
  clear: () => void;
}>()((set) => ({
  message: null,
  undo: null,
  say: (message, undo) => set({ message, undo: undo ?? null }),
  clear: () => set({ message: null, undo: null }),
}));

/**
 * The toast. `announce: false` for a second one drawn over a sheet (a row's preview), so VoiceOver hears it once, from
 * the page's.
 */
export function FlowToast({ announce = true }: { announce?: boolean } = {}) {
  const message = useFlowToast((s) => s.message);
  const undo = useFlowToast((s) => s.undo);
  const clear = useFlowToast((s) => s.clear);
  useEffect(() => {
    if (!message) return;
    if (announce) AccessibilityInfo.announceForAccessibility(message);
    const timer = setTimeout(clear, undo ? UNDO_MS : TOAST_MS);
    return () => clearTimeout(timer);
  }, [message, undo, clear, announce]);
  if (!message) return null;
  return (
    <ToastPill
      message={message}
      onUndo={
        undo
          ? () => {
              undo();
              clear();
            }
          : undefined
      }
      style={styles.place}
      testID="flow-toast"
      undoTestID="flow-toast-undo"
    />
  );
}

// Over the dock, 112 from the bottom of its box (`.toast`).
const styles = StyleSheet.create({
  place: { position: "absolute", bottom: 112 },
});
