// The held sheet (web HeldCaptureDrawer, without its voice session: that is T46): a formSheet over the app
// (app/held/[id].tsx) that settles a capture held for confirmation. It opens on the dock card's copy of the capture
// when it came from one (no spinner first) and reads it fresh. Settled here (saved or discarded), the dock card is
// read again so it turns filed, Logs and the app's data refetch, and the sheet shows how it ended with Done; a discard
// simply closes. Swiped away, nothing changes: the entry stays waiting in Logs. Opened on a capture that is no longer
// held (a stale link), it shows how that one ended.
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { CaptureResponse } from "@storelah/shared/domain/dto";

import { useCaptureQueue } from "@/features/capture/queue";
import { qk } from "@/lib/api/queries/keys";
import { invalidateRecords } from "@/lib/api/queries/records";
import { useSession } from "@/lib/auth/session";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { COLORS, RADII, SPACE } from "@/ui/tokens";

import { failureText, HeldConfirm } from "./HeldConfirm";
import { useCaptureView } from "./api";
import { CaptureResult } from "./CaptureResult";

export function HeldSheet({
  captureId,
  cardKey,
  onClose,
}: {
  captureId: string;
  cardKey?: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const { me } = useSession();
  const queue = useCaptureQueue(me?.user.id);
  // The dock card it was opened from (by key, else by capture), for its words and its copy of the capture.
  const [card] = useState(() =>
    queue?.snapshot().find((c) => (cardKey ? c.key === cardKey : c.captureId === captureId)),
  );
  const view = useCaptureView(captureId, card?.result);
  /** How it ended here: kept over the fresh copy, so a refetch cannot put the picker back mid-close. */
  const [settled, setSettled] = useState<CaptureResponse | null>(null);
  const result = settled ?? view.data;

  const onChange = useCallback(
    (r: CaptureResponse) => {
      if (r.capture.status === "needs_confirmation") return;
      setSettled(r);
      queryClient.setQueryData(qk.capture(captureId), r);
      void queryClient.invalidateQueries({ queryKey: qk.captureLogs });
      void invalidateRecords(queryClient, r.capture.collectionId ?? undefined);
      // The dock card turns filed (or goes) once its capture is read again.
      if (card) void queue?.recheck(card.key);
      if (r.capture.status === "discarded") onClose();
    },
    [queryClient, captureId, card, queue, onClose],
  );

  const heard = card?.heard || result?.transcript || result?.capture.transcript || undefined;
  const kind = card?.kind ?? (result?.capture.kind === "text" ? "text" : "voice");
  const held = result?.capture.status === "needs_confirmation";

  const close = (
    <PressableScale
      onPress={onClose}
      accessibilityRole="button"
      accessibilityLabel="Close"
      accessibilityHint="Leaves it waiting in Logs"
      testID="held-close"
      style={styles.close}
    >
      <Icon name="close" size={14} tone="ink2" strokeWidth={2} />
    </PressableScale>
  );

  return (
    <ScrollView
      style={styles.fill}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + SPACE.lg }]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      automaticallyAdjustKeyboardInsets
      testID="held-sheet"
    >
      {result ? (
        held ? (
          <HeldConfirm result={result} heard={heard} kind={kind} onChange={onChange} aside={close} />
        ) : (
          <View style={styles.done}>
            <View style={styles.doneHead}>{close}</View>
            <CaptureResult result={result} onChange={onChange} heard={heard} kind={kind} />
            <Button label="Done" onPress={onClose} testID="held-done" />
          </View>
        )
      ) : view.isError ? (
        <View style={styles.done}>
          <View style={styles.doneHead}>{close}</View>
          <Banner
            tone="bad"
            title="Couldn't load this entry"
            message={failureText(view.error, "Check your connection, then try again.")}
            action={{ label: "Try Again", onPress: () => void view.refetch() }}
            testID="held-load-error"
          />
        </View>
      ) : (
        <View style={styles.loading} testID="held-loading" accessibilityLabel="Loading" accessible>
          <Skeleton width="70%" height={22} />
          <Skeleton width="45%" height={16} />
          <Skeleton height={56} radius={RADII.md} />
          <Skeleton height={56} radius={RADII.md} />
        </View>
      )}
    </ScrollView>
  );
}

const CLOSE = 30;

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: COLORS.bg },
  content: { paddingHorizontal: SPACE.lg - 4, paddingTop: SPACE.lg },
  done: { gap: SPACE.md },
  doneHead: { flexDirection: "row", justifyContent: "flex-end" },
  loading: { gap: SPACE.sm + 4 },
  close: {
    width: CLOSE,
    height: CLOSE,
    borderRadius: CLOSE / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.surface,
  },
});
