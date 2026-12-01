// One Notifications entry in a dark sheet (DARK_SHEET) sized to what it holds (web NotificationsFeed EntrySheet + EntryDetails): the
// app it went into and its status as its row says them, what was heard as the sheet's large quote and when, then the
// recording's "Play audio" and what the person can act on or look at. A held entry's picker (one tap on an app saves
// it; HeldConfirm, the held sheet's own, in the sheet's dark ink) and a saved entry's row(s) as saved, shown at once. It
// opens on the row's copy from the Notifications cache (no spinner first) and reads the capture fresh, again every few
// seconds while it is still being worked on. A held entry settled here also moves on its dock card, which sent the
// person here. A spoken change (`changed`) shows the entry it changed and an Undo that sends its values from before back
// (the dock's own Undo, PATCH /api/records/:id): the only one for a change reported late or while offline, whose card
// never offered it.
import { useQueryClient, type InfiniteData, type QueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Platform, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { captureOutcome, type ChangedEntry } from "@storelah/shared/capture/held-reason";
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
import { useUpdateRecord } from "@/lib/api/queries/records";
import { qk } from "@/lib/api/queries/keys";
import { useSession } from "@/lib/auth/session";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { haptic } from "@/ui/haptics";
import { SheetClose } from "@/ui/SheetClose";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { DARK_SHEET, DarkSheetInkProvider, FONTS, RADII, SPACE, useSchemed } from "@/ui/tokens";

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
  // Sized to what it holds (the route's detents fit its contents), so it scrolls only past the screen's height.
  const { height } = useWindowDimensions();
  // Dark in both schemes: the band's raised grey in light, the board's dark page in dark (DARK_SHEET).
  const ground = useSchemed(DARK_SHEET).ground;

  return (
    <DarkSheetInkProvider>
      <ScrollView
        style={[styles.sheet, { backgroundColor: ground, maxHeight: height - insets.top }]}
        // iOS's fitted sheet already pads its foot by the home indicator's inset; Android's does not.
        contentContainerStyle={[
          styles.content,
          { paddingBottom: (Platform.OS === "ios" ? 0 : insets.bottom) + SPACE.lg },
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets
        indicatorStyle="white"
        testID="capture-detail"
      >
        {subject ? (
          <Header subject={subject} aside={close} />
        ) : (
          <View style={styles.header}>
            <View style={styles.headerText}>
              <Skeleton width="35%" height={16} />
              <Skeleton width="80%" height={28} />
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

        {subject && hasRecording(subject) ? (
          <View style={styles.player}>
            <MiniPlayer captureId={subject.id} />
          </View>
        ) : null}

        {subject?.status === "needs_confirmation" ? (
          view.data ? (
            state === "readOnly" ? (
              <Text variant="body" tone="ink2" testID="capture-detail-read-only">
                It’s waiting for you to choose where to save it. Changes are turned off for this account, so it can’t be
                saved from here.
              </Text>
            ) : (
              // The held sheet's picker, drawn on this dark ground (HeldConfirm follows the ink it sits on).
              <View testID="capture-detail-picker">
                <HeldConfirm
                  result={view.data}
                  onChange={onChange}
                  onPick={(p) => pick(view.data, p)}
                  kind={subject.kind === "text" ? "text" : "voice"}
                />
              </View>
            )
          ) : view.isError ? null : (
            <View style={styles.loading} testID="capture-detail-loading">
              <Skeleton width="55%" height={20} />
              <Skeleton height={56} radius={RADII.md} />
              <Skeleton height={56} radius={RADII.md} />
            </View>
          )
        ) : null}

        {view.data && changedOf(view.data) ? (
          <ChangedRow change={changedOf(view.data)!} canUndo={state === "ready"} />
        ) : subject && isSaved(subject) ? (
          <StoredRows view={view.data} failed={view.isError} />
        ) : null}
      </ScrollView>
    </DarkSheetInkProvider>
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
        <Text
          variant="title"
          tone={subject.transcript ? "ink" : "ink3"}
          style={styles.quote}
          testID="capture-detail-title"
        >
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

/** The entry a spoken change changed (`changed`, applied), or null for every other capture. */
function changedOf(view: CaptureResponse): ChangedEntry | null {
  const outcome = view.outcome ?? captureOutcome(view.capture);
  return outcome === "changed" && view.changed?.applied ? view.changed : null;
}

/**
 * What a spoken change changed, and its Undo: the values from before sent back, only the fields it changed, as the
 * dock's "Changed · Undo" does (CaptureEndings). Once undone, it says so; a refusal says why and can be tried again.
 * Not offered to an account whose changes are off.
 */
function ChangedRow({ change, canUndo }: { change: ChangedEntry; canUndo: boolean }) {
  const update = useUpdateRecord();
  const [undone, setUndone] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const undo = () => {
    setFailed(null);
    update
      .mutateAsync({ id: change.recordId, collectionId: change.collectionId, data: { ...change.before } })
      .then(() => {
        haptic.success();
        setUndone(true);
      })
      .catch((e: unknown) => {
        haptic.error();
        setFailed(failureText(e));
      });
  };
  return (
    <View style={styles.changed} testID="capture-detail-changed">
      <Text variant="body" tone="ink2">
        {undone
          ? `${change.name || change.table} is back as it was.`
          : `Changed ${change.name || "an entry"} in ${change.table}.`}
      </Text>
      {failed ? (
        <Text variant="caption" tone="bad" testID="capture-detail-undo-failed">
          {failed}
        </Text>
      ) : null}
      {canUndo && !undone ? (
        <Button
          label="Undo"
          variant="secondary"
          onPress={undo}
          loading={update.isPending}
          testID="capture-detail-undo"
        />
      ) : null}
    </View>
  );
}

/**
 * The row(s) this entry saved, shown at once under the quote, as they were saved (captures.entries; later edits in the
 * app are not reflected).
 */
function StoredRows({ view, failed }: { view: CaptureResponse | undefined; failed: boolean }) {
  if (!view) {
    return failed ? null : (
      <View style={styles.loading} testID="capture-detail-stored-loading">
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
    <View testID="capture-detail-stored">
      <EntryFields fields={collection.fields} rows={rows} editable={false} testID="capture-detail-fields" />
    </View>
  );
}

// One rhythm down the sheet: SPACE.lg between its parts (header, player, picker or table), SPACE.sm inside the header.
const styles = StyleSheet.create({
  sheet: { flexGrow: 0 },
  content: { paddingHorizontal: SPACE.lg - 4, paddingTop: SPACE.lg, gap: SPACE.lg },
  header: { flexDirection: "row", alignItems: "flex-start", gap: SPACE.sm + 4 },
  headerText: { flex: 1, gap: SPACE.sm },
  app: { flexDirection: "row", alignItems: "center", gap: SPACE.sm, minHeight: 30 },
  status: { flexDirection: "row", alignItems: "center", gap: SPACE.xs + 2 },
  // The sheet's hero: what was said, large and tight.
  quote: { fontFamily: FONTS.semibold, fontSize: 27, lineHeight: 32, letterSpacing: -0.5 },
  loading: { gap: SPACE.sm + 4 },
  changed: { gap: SPACE.sm + 4, alignItems: "flex-start" },
  player: { flexDirection: "row", justifyContent: "flex-start" },
  shrink: { flexShrink: 1 },
});
