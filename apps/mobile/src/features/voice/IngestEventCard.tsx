// One entry the voice agent saved or asked about (web IngestEventCard.tsx): its status, the table, the values, how sure
// the router was and the other tables it weighed (probability bars in the Notifications greys and green). Actions go back to
// the agent as RPCs: Confirm a pending entry, Undo a saved one, or move it to another table this session has seen.
import { memo, useState } from "react";
import { StyleSheet, View } from "react-native";

import { formatValue } from "@storelah/shared/format";
import { timeOfDay } from "@storelah/shared/logs/days";
import type { IngestEvent, IngestEventStatus } from "@storelah/shared/voice/contracts";
import { INGEST_STATUS_LABEL, pct, topAlternatives } from "@storelah/shared/voice/session";

import { Button } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { Chip, type ChipTone } from "@/ui/Chip";
import { useDisplayPrefs } from "@/ui/display-prefs";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, RADII, SPACE } from "@/ui/tokens";

const TONE: Record<IngestEventStatus, ChipTone> = {
  saved: "ok",
  confirmed: "ok",
  updated: "ok",
  moved: "ok",
  needs_clarification: "warn",
  undone: "neutral",
};

export type TableOption = { key: string; label: string };

const clamp = (p: number) => Math.max(0, Math.min(1, p));

/** "4:41 pm" in APP_TZ, as Notifications shows the same entry; blank for an unreadable `at` (timeOfDay throws on one). */
function timeOf(at: string): string {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? "" : timeOfDay(d);
}

type Busy = "confirm" | "undo" | "move" | null;

export const IngestEventCard = memo(function IngestEventCard({
  event,
  tables,
  disabled,
  onConfirm,
  onUndo,
  onReassign,
}: {
  event: IngestEvent;
  /** Every table this session has seen, to move an entry to. */
  tables: TableOption[];
  disabled: boolean;
  onConfirm: (turnId: string) => Promise<void>;
  onUndo: (recordId: string) => Promise<void>;
  onReassign: (recordId: string, tableKey: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState<Busy>(null);
  const [moving, setMoving] = useState(false);
  // An undone card steps back (its actions are gone); under Increase Contrast it keeps full strength, its chip says so.
  const { increaseContrast } = useDisplayPrefs();
  const status = event.status in TONE ? event.status : "saved";
  const fields = Object.entries(event.fields ?? {});
  const alternatives = topAlternatives(event);
  const moveTo = tables.filter((t) => t.key !== event.table_key);
  const live = event.status !== "undone" && event.status !== "needs_clarification";
  const recordId = event.record_id;
  const off = disabled || busy != null;

  async function run(kind: Exclude<Busy, null>, action: () => Promise<void>) {
    setBusy(kind);
    try {
      await action();
      if (kind === "move") setMoving(false);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card
      style={event.status === "undone" && !increaseContrast ? styles.undone : null}
      testID={`voice-event-${event.turn_id}`}
    >
      <View style={styles.head}>
        <Chip tone={TONE[status]}>{INGEST_STATUS_LABEL[status]}</Chip>
        <Text variant="label" numberOfLines={1} style={styles.flex}>
          {event.table ?? "No table yet"}
        </Text>
        <Text variant="caption" tone="ink3" tabular>
          {timeOf(event.at)}
        </Text>
      </View>

      {event.said ? (
        <Text variant="body" tone="ink2">
          “{event.said}”
        </Text>
      ) : null}

      {fields.length > 0 ? (
        <View style={styles.fields}>
          {fields.map(([k, v]) => {
            const column = event.columns?.find((c) => c.key === k);
            return (
              <View key={k} style={styles.field}>
                <Text variant="caption" tone="ink3" style={styles.key} numberOfLines={1}>
                  {column?.label ?? k}
                </Text>
                <Text variant="label" style={styles.flex}>
                  {formatValue(v, column) || "—"}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}

      {event.confidence != null || alternatives.length > 0 ? (
        <View style={styles.sure} accessibilityLabel="How sure">
          <Text variant="caption" tone="ink3">
            {event.confidence != null ? `Which table · confidence ${pct(event.confidence)}` : "Which table"}
          </Text>
          {alternatives.map((a) => {
            const picked = a.table_key === event.table_key;
            return (
              <View
                key={a.table_key}
                style={styles.alt}
                accessible
                accessibilityLabel={`${a.table} ${pct(a.probability)}`}
              >
                <Text variant="caption" tone={picked ? "ink" : "ink2"} numberOfLines={1} style={styles.altName}>
                  {a.table}
                </Text>
                <View style={styles.track}>
                  <View
                    style={[
                      styles.fill,
                      picked ? styles.fillPicked : null,
                      { width: `${clamp(a.probability) * 100}%` },
                    ]}
                  />
                </View>
                <Text variant="caption" tone={picked ? "ink" : "ink3"} tabular style={styles.altPct}>
                  {pct(a.probability)}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}

      {event.status === "needs_clarification" ? (
        <Button
          label="Confirm"
          loading={busy === "confirm"}
          disabled={off}
          onPress={() => void run("confirm", () => onConfirm(event.turn_id))}
          testID={`voice-confirm-${event.turn_id}`}
        />
      ) : null}

      {live && recordId ? (
        <View style={styles.actions}>
          <Button
            label="Undo"
            variant="secondary"
            loading={busy === "undo"}
            disabled={off}
            onPress={() => void run("undo", () => onUndo(recordId))}
            style={styles.flex}
            testID={`voice-undo-${recordId}`}
          />
          {moveTo.length > 0 ? (
            <Button
              label={moving ? "Cancel" : "Move To…"}
              variant="secondary"
              disabled={off}
              onPress={() => setMoving((m) => !m)}
              style={styles.flex}
              testID={`voice-move-${recordId}`}
            />
          ) : null}
        </View>
      ) : null}

      {moving && live && recordId ? (
        <View style={styles.targets} accessibilityRole="radiogroup" accessibilityLabel="Move to table">
          {moveTo.map((t) => (
            <PressableScale
              key={t.key}
              onPress={() => void run("move", () => onReassign(recordId, t.key))}
              disabled={off}
              accessibilityRole="button"
              accessibilityLabel={`Move to ${t.label}`}
              style={styles.target}
              testID={`voice-move-to-${t.key}`}
            >
              <Text variant="label" numberOfLines={1}>
                {t.label}
              </Text>
            </PressableScale>
          ))}
        </View>
      ) : null}
    </Card>
  );
});

const styles = StyleSheet.create({
  undone: { opacity: 0.6 },
  head: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  flex: { flex: 1 },
  fields: { gap: SPACE.xs + 2 },
  field: { flexDirection: "row", gap: SPACE.md, alignItems: "baseline" },
  key: { width: 96 },
  sure: { gap: SPACE.xs + 2 },
  alt: { flexDirection: "row", alignItems: "center", gap: SPACE.sm + 4 },
  altName: { width: 96 },
  altPct: { width: 36, textAlign: "right" },
  track: { flex: 1, height: 6, borderRadius: RADII.pill, backgroundColor: COLORS.surface2, overflow: "hidden" },
  fill: { height: "100%", borderRadius: RADII.pill, backgroundColor: COLORS.lineStrong },
  fillPicked: { backgroundColor: COLORS.ok },
  actions: { flexDirection: "row", gap: SPACE.sm },
  targets: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm },
  target: {
    minHeight: 36,
    justifyContent: "center",
    paddingHorizontal: SPACE.md - 2,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.lineStrong,
    backgroundColor: COLORS.bg,
  },
});
