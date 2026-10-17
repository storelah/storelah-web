// One Notifications entry in a sheet (web NotificationsFeed EntrySheet + EntryDetails): the app it went into and its
// status as its row says them, what was heard and when, then only what the person can act on. A held entry's picker (one tap on an app saves it; HeldConfirm, the
// held sheet's own), a saved entry's "View saved data" (folded), and the recording as one "Play audio" pill at the
// right. It opens on the row's copy from the Notifications cache (no spinner first) and reads the capture fresh, again every few
// seconds while it is still being worked on. A held entry settled here also moves on its dock card, which sent the
// person here.
import { useQueryClient, type InfiniteData, type QueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { placeName } from "@storelah/shared/capture/held-reason";
import type { CaptureResponse } from "@storelah/shared/domain/dto";
import { timeOfDay } from "@storelah/shared/logs/days";
import { NOTIFICATION_LOAD_FAILED } from "@storelah/shared/logs/notification";

import { EntryFields } from "@/features/capture/held/EntryFields";
import { HeldConfirm } from "@/features/capture/held/HeldConfirm";
import { usePickHeld } from "@/features/capture/held/save";
import { useSettleCapture } from "@/features/capture/held/settle";
import { useCaptureQueue } from "@/features/capture/queue";
import { failureText } from "@/lib/api/client";
import { useCaptureView, type CapturesPage } from "@/lib/api/queries/captures";
import { qk } from "@/lib/api/queries/keys";
import { useSession } from "@/lib/auth/session";
import { Banner } from "@/ui/Banner";
import { Icon } from "@/ui/Icon";
import { FADE_IN, QUICK_FADE_OUT } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { SheetClose } from "@/ui/SheetClose";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { COLORS, RADII, SPACE } from "@/ui/tokens";

import { isSaved, notificationOf, StatusMark, titleOf, type MarkSubject } from "./marks";
import { MiniPlayer } from "./MiniPlayer";

type LogRowData = CapturesPage["rows"][number];
/** What the sheet's header and body read: a row's fields, from the cached row or the fresh capture. */
type Subject = MarkSubject & { kind: string; createdAt: string; mediaKey?: string | null };

/** While an entry is still being worked on, how often the sheet reads it again. */
export const DETAIL_POLL_MS = 3_000;

/** The entry's row in any loaded Notifications page (all apps' or one app's), for a header that shows at once. */
export function cachedLogRow(client: QueryClient, id: string): LogRowData | undefined {
  for (const [, data] of client.getQueriesData<InfiniteData<CapturesPage>>({ queryKey: qk.captureLogs })) {
    for (const page of data?.pages ?? []) {
      const row = page.rows.find((r) => r.id === id);
      if (row) return row;
    }
  }
  return undefined;
}

/** A fresh capture as a row: where it was filed comes from its table (the row's app columns are a join on it). */
function subjectOf(view: CaptureResponse): Subject {
  const { capture, collection } = view;
  return {
    id: capture.id,
    status: capture.status,
    transcript: capture.transcript,
    kind: capture.kind,
    createdAt: capture.createdAt,
    mediaKey: capture.mediaKey,
    appName: collection?.appName ?? null,
    collectionId: capture.collectionId,
    decision: capture.decision,
    entries: capture.entries,
  };
}

const hasRecording = (c: Subject) => c.kind === "voice" && !!c.mediaKey;

export function CaptureDetail({ captureId, onClose }: { captureId: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const { state, me } = useSession();
  // The dock's queue, bound by the same rule as the dock's (only a session that can capture), so opening this as a
  // read-only account never binds one the dock leaves off.
  const queue = useCaptureQueue(state === "ready" ? me?.user.id : undefined);
  const [cached] = useState(() => cachedLogRow(queryClient, captureId));
  const view = useCaptureView(captureId, undefined, {
    refetchInterval: (q) => (q.state.data?.capture.status === "processing" ? DETAIL_POLL_MS : false),
  });
  const subject: Subject | undefined = view.data ? subjectOf(view.data) : cached;

  /** A held entry settled here moves on as in the held sheet; any dock card on it ("Choose where to save") too. */
  const onChange = useSettleCapture(captureId, { queue, onClose });
  /** A place chosen here closes the sheet and saves in the background, as in the held drawer. */
  const pick = usePickHeld({ queue, onClose });

  const close = <SheetClose onPress={onClose} testID="capture-detail-close" />;

  return (
    <ScrollView
      style={styles.fill}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + SPACE.lg }]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      automaticallyAdjustKeyboardInsets
      testID="capture-detail"
    >
      {subject ? (
        <Header subject={subject} aside={close} />
      ) : (
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Skeleton width="35%" height={16} />
            <Skeleton width="80%" height={20} />
            <Skeleton width="25%" height={14} />
          </View>
          {close}
        </View>
      )}

      {view.isError && !view.data ? (
        <Banner
          tone="bad"
          title={NOTIFICATION_LOAD_FAILED.entry}
          message={failureText(view.error)}
          action={{ label: "Try Again", onPress: () => void view.refetch() }}
          testID="capture-detail-error"
        />
      ) : null}

      {subject?.status === "needs_confirmation" ? (
        view.data ? (
          state === "readOnly" ? (
            <Text variant="body" tone="ink2" testID="capture-detail-read-only">
              It’s waiting for you to choose where to save it. Changes are turned off for this account, so it can’t be
              saved from here.
            </Text>
          ) : (
            <HeldConfirm
              result={view.data}
              onChange={onChange}
              onPick={(p) => pick(view.data, p)}
              kind={subject.kind === "text" ? "text" : "voice"}
            />
          )
        ) : view.isError ? null : (
          <View style={styles.loading} testID="capture-detail-loading">
            <Skeleton width="55%" height={20} />
            <Skeleton height={56} radius={RADII.md} />
            <Skeleton height={56} radius={RADII.md} />
          </View>
        )
      ) : null}

      {subject && isSaved(subject) ? <StoredData view={view.data} failed={view.isError} /> : null}

      {subject && hasRecording(subject) ? (
        <View style={styles.player}>
          <MiniPlayer captureId={subject.id} />
        </View>
      ) : null}
    </ScrollView>
  );
}

/** The row's app and status, what was heard (the sheet's title) and, muted, the time; the close button beside. */
function Header({ subject, aside }: { subject: Subject; aside: ReactNode }) {
  const n = notificationOf(subject);
  return (
    <View style={styles.header}>
      <View style={styles.headerText}>
        <View accessible accessibilityLabel={n.label} testID="capture-detail-app" style={styles.app}>
          <Text variant="label" numberOfLines={1} style={styles.shrink}>
            {n.app}
          </Text>
          {n.status ? (
            <View style={styles.status}>
              <StatusMark state={n.state} testID="capture-detail-status" />
              <Text variant="caption" tone={n.state === "needs" ? "ink" : "ink3"}>
                {n.status}
              </Text>
            </View>
          ) : null}
        </View>
        <Text variant="heading" tone={subject.transcript ? "ink" : "ink3"} testID="capture-detail-title">
          {titleOf(subject)}
        </Text>
        <Text variant="caption" tone="ink3" testID="capture-detail-meta">
          {timeOfDay(subject.createdAt)}
        </Text>
      </View>
      {aside}
    </View>
  );
}

/**
 * "View saved data", folded by default: the app and table, and the row(s) this entry saved there as they were saved
 * (captures.entries; later edits in the app are not reflected).
 */
function StoredData({ view, failed }: { view: CaptureResponse | undefined; failed: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.disclosure}>
      <PressableScale
        onPress={() => setOpen((o) => !o)}
        haptic="selection"
        feedback="opacity"
        accessibilityRole="button"
        accessibilityLabel="View saved data"
        accessibilityState={{ expanded: open }}
        testID="capture-detail-stored-toggle"
        style={styles.disclosureHead}
      >
        <Text variant="label" tone="ink2">
          View saved data
        </Text>
        <View style={open && styles.flipped}>
          <Icon name="chevronDown" size={16} tone="ink3" strokeWidth={1.8} />
        </View>
      </PressableScale>
      {open ? (
        <Animated.View
          entering={FADE_IN}
          exiting={QUICK_FADE_OUT}
          style={styles.disclosureBody}
          testID="capture-detail-stored"
        >
          <StoredRows view={view} failed={failed} />
        </Animated.View>
      ) : null}
    </View>
  );
}

function StoredRows({ view, failed }: { view: CaptureResponse | undefined; failed: boolean }) {
  if (!view) {
    return failed ? null : (
      <View style={styles.loading}>
        <Skeleton width="50%" height={14} />
        <Skeleton height={88} radius={RADII.md} />
      </View>
    );
  }
  const { collection } = view;
  const rows = view.capture.entries ?? [];
  if (!collection) {
    return (
      <Text variant="caption" tone="ink3">
        Its table no longer exists.
      </Text>
    );
  }
  if (rows.length === 0) {
    return (
      <Text variant="caption" tone="ink3">
        Nothing was saved.
      </Text>
    );
  }
  return (
    <View style={styles.stored}>
      <Text variant="caption" tone="ink2" numberOfLines={1}>
        {placeName(collection.appName, collection.label)}
      </Text>
      <EntryFields fields={collection.fields} rows={rows} editable={false} testID="capture-detail-fields" />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: COLORS.bg },
  content: { paddingHorizontal: SPACE.lg - 4, paddingTop: SPACE.lg, gap: SPACE.md + 4 },
  header: { flexDirection: "row", alignItems: "flex-start", gap: SPACE.sm + 4 },
  headerText: { flex: 1, gap: SPACE.xs },
  app: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  status: { flexDirection: "row", alignItems: "center", gap: SPACE.xs + 2 },
  loading: { gap: SPACE.sm + 4 },
  player: { flexDirection: "row", justifyContent: "flex-end" },
  disclosure: { gap: SPACE.sm },
  disclosureHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 44,
    paddingHorizontal: SPACE.xs,
  },
  disclosureBody: { gap: SPACE.sm },
  flipped: { transform: [{ rotate: "180deg" }] },
  stored: { gap: SPACE.sm + 4 },
  shrink: { flexShrink: 1 },
});
