// The held sheet (web HeldCaptureDrawer): the choose-where-to-save drawer, a formSheet over the app (app/held/[id].tsx)
// for a capture held for confirmation. It opens on the dock card's copy of the capture when it came from one (no spinner
// first) and reads it fresh, then asks HeldConfirm's one question at a time. A choice closes it at once and the entry
// saves in the background (save.ts). A missing detail is answered and saved here, then it shows how it ended with Done;
// a discard simply closes. Swiped away, nothing changes: the entry stays Unsaved in Notifications. Opened on a capture
// that is no longer held (a stale link), it shows how that one ended.
import { useCallback, useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { CaptureResponse } from "@storelah/shared/domain/dto";
import { NOTIFICATION_LOAD_FAILED } from "@storelah/shared/logs/notification";

import { useCaptureQueue } from "@/features/capture/queue";
import { failureText } from "@/lib/api/client";
import { useCaptureView } from "@/lib/api/queries/captures";
import { useSession } from "@/lib/auth/session";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { SheetClose } from "@/ui/SheetClose";
import { Skeleton } from "@/ui/Skeleton";
import { RADII, SPACE, useTheme } from "@/ui/tokens";

import { HeldConfirm } from "./HeldConfirm";
import { CaptureResult } from "./CaptureResult";
import { usePickHeld } from "./save";
import { useSettleCapture } from "./settle";
import { useKeyboardSlack } from "./useKeyboardSlack";

export function HeldSheet({
  captureId,
  cardKey,
  onClose,
}: {
  captureId: string;
  cardKey?: string;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const t = useTheme();
  const scroll = useRef<ScrollView>(null);
  const onScroll = useKeyboardSlack(scroll);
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

  const settle = useSettleCapture(captureId, { queue, cardKey: card?.key, onClose });
  const onChange = useCallback(
    (r: CaptureResponse) => {
      if (r.capture.status !== "needs_confirmation") setSettled(r);
      settle(r);
    },
    [settle],
  );

  const heard = card?.heard || result?.transcript || result?.capture.transcript || undefined;
  const kind = card?.kind ?? (result?.capture.kind === "text" ? "text" : "voice");
  const held = result?.capture.status === "needs_confirmation";

  const pick = usePickHeld({ queue, cardKey: card?.key, onClose });

  const close = (
    <SheetClose onPress={onClose} testID="held-close" accessibilityHint="Leaves it waiting in Notifications" />
  );

  return (
    <ScrollView
      ref={scroll}
      style={[styles.fill, { backgroundColor: t.ink.bg }]}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + SPACE.lg }]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      automaticallyAdjustKeyboardInsets
      onScroll={onScroll}
      scrollEventThrottle={16}
      testID="held-sheet"
    >
      {result ? (
        held ? (
          <HeldConfirm
            result={result}
            heard={heard}
            kind={kind}
            onChange={onChange}
            onPick={(p) => pick(result, p)}
            aside={close}
          />
        ) : (
          <View style={styles.done}>
            <View style={styles.doneHead}>{close}</View>
            <CaptureResult
              result={result}
              onChange={onChange}
              onPick={(p) => pick(result, p)}
              heard={heard}
              kind={kind}
            />
            <Button label="Done" onPress={onClose} testID="held-done" />
          </View>
        )
      ) : view.isError ? (
        <View style={styles.done}>
          <View style={styles.doneHead}>{close}</View>
          <Banner
            tone="bad"
            title={NOTIFICATION_LOAD_FAILED.entry}
            message={failureText(view.error)}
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

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { paddingHorizontal: SPACE.lg - 4, paddingTop: SPACE.lg },
  done: { gap: SPACE.md },
  doneHead: { flexDirection: "row", justifyContent: "flex-end" },
  loading: { gap: SPACE.sm + 4 },
});
