// How a Notifications entry reads (web notifications/NotificationsFeed.tsx), kept in one place for the two things that
// draw it: the feed's rows and the capture detail sheet's header. The words come from the shared notificationOf (the
// app it was saved into, or "Unsaved", and one status); this file draws that status's one quiet mark.
import type { ReactElement } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";

import type { NotificationState, NotificationSubject } from "@storelah/shared/logs/notification";

import { Icon } from "@/ui/Icon";
import { useInk } from "@/ui/tokens";

export { notificationOf, notificationTitle as titleOf } from "@storelah/shared/logs/notification";

/** The parts of an entry its line reads: a Notifications row, or a capture as GET /api/captures/:id gives it. */
export type MarkSubject = NotificationSubject & {
  id: string;
  transcript: string | null;
};

export const isSaved = (c: Pick<MarkSubject, "status">) => c.status === "saved" || c.status === "confirmed";

/** The side of the box every mark is drawn in, so the words after it line up whatever the state. */
const MARK = 12;

/**
 * The status's one mark, small and drawn beside its words (which carry the meaning; the mark is hidden from assistive
 * tech): a spinner while it is worked on, an amber dot when it waits on the person, a hollow ring for not saved, a dash
 * for discarded, a tick for a saved entry whose app is gone. Drawn only beside words: a filed entry, whose app's name
 * says it all, has neither.
 */
export function StatusMark({ state, testID }: { state: NotificationState; testID?: string }) {
  const ink = useInk();
  let mark: ReactElement;
  switch (state) {
    case "working":
      mark = <ActivityIndicator size="small" color={ink.ink3} style={styles.spinner} />;
      break;
    case "needs":
      mark = <View style={[styles.dot, { backgroundColor: ink.warn }]} />;
      break;
    case "failed":
      mark = <View style={[styles.ring, { borderColor: ink.ink3 }]} />;
      break;
    case "discarded":
      mark = <View style={[styles.dash, { backgroundColor: ink.ink3 }]} />;
      break;
    default:
      mark = <Icon name="check" size={MARK} tone="ink3" strokeWidth={2.2} />;
  }
  return (
    <View
      testID={testID ? `${testID}-${state}` : undefined}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.box}
    >
      {mark}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: MARK, height: MARK, alignItems: "center", justifyContent: "center" },
  // The small system spinner (20pt) drawn at the mark's size.
  spinner: { transform: [{ scale: 0.6 }] },
  dot: { width: 7, height: 7, borderRadius: 3.5 },
  ring: { width: 8, height: 8, borderRadius: 4, borderWidth: 1.5 },
  dash: { width: 8, height: 1.5, borderRadius: 1 },
});
