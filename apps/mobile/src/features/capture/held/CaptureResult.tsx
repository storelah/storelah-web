// A capture's outcome (web CaptureResult.tsx): what was saved, or why not. A held one (needs_confirmation) is the
// choose-where-to-save picker (HeldConfirm). A saved one names its entries and where they went; any other ending says how it ended
// (in its Notifications row's words, a status with its own icon shape, never colour alone), what was heard, why it
// failed, and the entry as it stood.
import { StyleSheet, View } from "react-native";

import { placeName } from "@storelah/shared/capture/held-reason";
import { rowName, type PickPlace } from "@storelah/shared/capture/held-places";
import type { CaptureResponse } from "@storelah/shared/domain/dto";
import { NOTIFICATION_STATUS } from "@storelah/shared/logs/notification";

import { Icon, type IconName } from "@/ui/Icon";
import { Text } from "@/ui/Text";
import { SPACE, type Tone } from "@/ui/tokens";

import { EntryFields } from "./EntryFields";
import { HeldConfirm } from "./HeldConfirm";

/**
 * Each status in words, the words its Notifications row uses (NOTIFICATION_STATUS), with an icon shape and a tone
 * (web CaptureResult STATUS).
 */
export const CAPTURE_STATUS: Record<string, { text: string; icon: IconName; tone: Tone }> = {
  processing: { text: NOTIFICATION_STATUS.working, icon: "refresh", tone: "ink3" },
  saved: { text: "Saved automatically", icon: "checkCircle", tone: "ok" },
  needs_confirmation: { text: NOTIFICATION_STATUS.choose, icon: "help", tone: "warn" },
  confirmed: { text: NOTIFICATION_STATUS.saved, icon: "checkCircle", tone: "ok" },
  discarded: { text: NOTIFICATION_STATUS.discarded, icon: "minus", tone: "ink3" },
  failed: { text: NOTIFICATION_STATUS.failed, icon: "error", tone: "ink3" },
};

/** "2 entries saved to Money › Expenses". */
export function savedSummary(result: CaptureResponse): string {
  const n = result.capture.entries?.length ?? 0;
  const c = result.collection;
  return `${n} ${n === 1 ? "entry" : "entries"} saved${c ? ` to ${placeName(c.appName, c.label)}` : ""}`;
}

export function CaptureResult({
  result,
  onChange,
  onPick,
  heard,
  kind,
}: {
  result: CaptureResponse;
  onChange: (r: CaptureResponse) => void;
  /** A held one's choice of place (HeldConfirm). */
  onPick: (place: PickPlace) => void;
  heard?: string;
  kind?: "voice" | "text";
}) {
  const { capture } = result;
  const collection = result.collection;

  if (capture.status === "needs_confirmation") {
    return <HeldConfirm result={result} onChange={onChange} onPick={onPick} heard={heard} kind={kind} />;
  }

  if (capture.status === "saved" || capture.status === "confirmed") {
    const names = (capture.entries ?? []).map((e) => rowName(collection?.fields ?? [], e));
    return (
      <View style={styles.block} testID="capture-result-saved" accessible accessibilityLiveRegion="polite">
        <View style={styles.row}>
          <Icon name="checkCircle" size={20} tone="ok" strokeWidth={2} />
          <Text variant="heading" style={styles.shrink}>
            {savedSummary(result)}
          </Text>
        </View>
        {names.map((n, i) => (
          <Text key={i} variant="body" tone="ink2" style={styles.indent}>
            {n}
          </Text>
        ))}
      </View>
    );
  }

  const status = CAPTURE_STATUS[capture.status] ?? CAPTURE_STATUS.failed;
  // A discarded capture keeps the reason it was held for, which no longer applies: only a failure's reason is said.
  const reason = capture.status === "discarded" ? null : capture.error;
  return (
    <View style={styles.block} testID={`capture-result-${capture.status}`}>
      <View style={styles.row}>
        <Icon name={status.icon} size={18} tone={status.tone} strokeWidth={2} />
        <Text variant="label" tone={status.tone === "ink3" ? "ink2" : status.tone}>
          {status.text}
        </Text>
        {collection ? (
          <Text variant="caption" tone="ink2" numberOfLines={1} style={styles.shrink}>
            → {placeName(collection.appName, collection.label)}
          </Text>
        ) : null}
      </View>
      {capture.transcript ? (
        <Text variant="body" tone="ink2">
          Heard: <Text tone="ink">“{capture.transcript}”</Text>
        </Text>
      ) : null}
      {reason ? (
        <Text variant="body" tone="ink2">
          {reason}
        </Text>
      ) : null}
      {collection && capture.status !== "failed" && (capture.entries?.length ?? 0) > 0 ? (
        <EntryFields fields={collection.fields} rows={capture.entries ?? []} editable={false} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: SPACE.sm },
  row: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  shrink: { flexShrink: 1 },
  indent: { paddingLeft: 20 + SPACE.sm },
});
