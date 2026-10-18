// Taking back a wrongly heard capture: the × a new row offers for a moment (store/fresh.ts) and what tapping it does.
// The entry is removed on the server at once (POST /api/collections/:id/records/delete, the same delete as "My data":
// the capture is already filed, so there is nothing left to discard), its row leaves every list straight away, and a
// quiet toast says so. If the server refuses, the row comes back and the toast says it was not removed.
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import Animated from "react-native-reanimated";

import { qk } from "@/lib/api/queries/keys";
import { useDeleteRecords } from "@/lib/api/queries/records";
import type { CollectionSummary } from "@/lib/api/queries/summary";
import { useFreshStore } from "@/store/fresh";
import { Icon } from "@/ui/Icon";
import { FADE_OUT, QUICK_FADE_IN } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { TOAST_MS } from "@/ui/Toast";

export const REMOVE_LABEL = "Remove, wrongly heard";
export const REMOVED = "Entry removed";
export const NOT_REMOVED = "Couldn't remove it. Try again.";

const NONE: ReadonlySet<string> = new Set();

/**
 * Removing new entries of one table: `remove(id)` deletes it, `gone` holds what was removed here (a list the server
 * has not read again yet leaves those out), and `toast` is what the toast says, while it shows.
 */
export function useRemoveFresh(collectionId: string) {
  const client = useQueryClient();
  const { mutateAsync } = useDeleteRecords(collectionId);
  const [gone, setGone] = useState<ReadonlySet<string>>(NONE);
  const [toast, setToast] = useState<{ text: string } | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const remove = useCallback(
    (id: string) => {
      useFreshStore.getState().forget(id);
      setGone((g) => new Set(g).add(id));
      setToast({ text: REMOVED });
      // The count drops with the row; the summary's refetch after the delete settles it either way.
      client.setQueryData<CollectionSummary>(qk.collectionSummary(collectionId), (s) =>
        s ? { ...s, total: Math.max(0, s.total - 1) } : s,
      );
      mutateAsync([id]).catch(() => {
        setGone((g) => {
          const next = new Set(g);
          next.delete(id);
          return next;
        });
        setToast({ text: NOT_REMOVED });
      });
    },
    [client, collectionId, mutateAsync],
  );

  return { remove, gone, toast: toast?.text ?? null };
}

/** The small grey × on the right of a new row: there for a moment, then it fades away. */
export function FreshRemoveButton({
  onPress,
  style,
  testID,
}: {
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  return (
    <Animated.View entering={QUICK_FADE_IN} exiting={FADE_OUT} style={style}>
      <PressableScale
        onPress={onPress}
        haptic="light"
        accessibilityRole="button"
        accessibilityLabel={REMOVE_LABEL}
        testID={testID}
        style={styles.button}
      >
        <Icon name="close" size={14} tone="ink3" strokeWidth={2} />
      </PressableScale>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  button: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
});
