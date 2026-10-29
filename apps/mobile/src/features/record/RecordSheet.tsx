// One entry of a table in its sheet (app/record/[id].tsx): the Data grid's row, or a row on Home's band. Its table and
// ID in small grey ("Expenses · #127") over its title (the table's identifying field, which is not repeated below),
// then every other field in the schema's order, each formatted by its type: a short value on one line beside its name,
// a long one stacked under its name in full (never clamped), a yes/no as a switch. Fields edit in place: a tap turns a
// value into its input (FieldValueInput, the held sheet's own), and the change is saved when it loses focus or a choice
// is picked (PATCH /api/records/:id through useUpdateRecord, so every list showing the entry has it at once). There is
// no Edit button. "Added <date, time>" closes the list when the read carries the entry's creation time; Delete is a
// plain red word at the foot, confirmed in an action sheet. On Home it is drawn on the band's dark ground: every colour
// comes from the ink it sits on.
import { useState } from "react";
import { StyleSheet, Switch, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { formatDateTime, formatValue } from "@storelah/shared/format";

import { FieldValueInput } from "@/features/capture/held/EntryFields";
import { useDeleteRecords, useUpdateRecord } from "@/lib/api/queries/records";
import { useRecordRow, type TableRow } from "@/lib/api/queries/rows";
import { gridFields, identifyingField, type GridField } from "@/renderer/grid";
import type { Collection } from "@/renderer/views";
import { confirmInSheet } from "@/ui/alerts";
import { haptic } from "@/ui/haptics";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { controlInk, RADII, SPACE, TEXT, useInk } from "@/ui/tokens";

/** A value longer than this (or with a line break) is stacked under its name rather than beside it. */
export const LONG_VALUE = 28;

/** Whether a value is drawn stacked under its name: long text, or text of several lines. */
export function isLong(text: string): boolean {
  return text.length > LONG_VALUE || text.includes("\n");
}

/** "Expenses · #127": the table and the entry's ID, over its title. */
export const recordKicker = (table: string, seq: number) => `${table} · #${seq}`;

/** "Added 21 Oct 2026, 9:02 pm" from the entry's creation time; null without one. */
export function addedLine(createdAt: unknown): string | null {
  return typeof createdAt === "string" && createdAt !== "" ? `Added ${formatDateTime(createdAt)}` : null;
}

export function RecordSheet({
  col,
  id,
  canEdit,
  onClose,
}: {
  col: Collection;
  id: string;
  /** A writable session: values edit in place and Delete shows. */
  canEdit: boolean;
  onClose: () => void;
}) {
  const ink = useInk();
  const { row, loading, missing } = useRecordRow(col.id, id);
  const fields = gridFields(col);
  const title = identifyingField(fields);
  const added = addedLine(row?.createdAt);
  if (!row) return loading ? <RecordSheetPlaceholder /> : missing ? <RecordSheetPlaceholder missing /> : null;
  return (
    <KeyboardAwareScrollView
      style={styles.scroll}
      contentContainerStyle={styles.sheet}
      bottomOffset={SPACE.lg}
      keyboardShouldPersistTaps="handled"
      testID="record-sheet"
    >
      <Text variant="caption" tone="ink3" testID="record-kicker">
        {recordKicker(col.label, row.seq)}
      </Text>
      {title ? (
        <FieldValue field={title} row={row} col={col} canEdit={canEdit} heading />
      ) : null}
      <View style={[styles.list, { borderTopColor: ink.line }]}>
        {fields
          .filter((f) => f !== title)
          .map((f) => (
            <FieldValue key={f.key} field={f} row={row} col={col} canEdit={canEdit} />
          ))}
      </View>
      {added ? (
        <Text variant="caption" tone="ink3" style={styles.added} testID="record-added">
          {added}
        </Text>
      ) : null}
      {canEdit ? <DeleteButton col={col} row={row} onDeleted={onClose} /> : null}
    </KeyboardAwareScrollView>
  );
}

/**
 * The sheet before its entry is there: a quiet loading shape while it (or its app, opened cold from a link) is read,
 * or, `missing`, the line saying the entry is gone.
 */
export function RecordSheetPlaceholder({ missing = false }: { missing?: boolean }) {
  return (
    <View style={styles.sheet} testID="record-sheet">
      {missing ? (
        <Text tone="ink3" style={styles.missing} testID="record-missing">
          This entry is no longer here.
        </Text>
      ) : (
        <View style={styles.loading} testID="record-loading">
          <Skeleton height={14} width="40%" radius={RADII.sm} />
          <Skeleton height={22} width="70%" radius={RADII.sm} />
        </View>
      )}
    </View>
  );
}

/** One field: its name and value, a tap away from its input (or the title, drawn as the sheet's heading). */
function FieldValue({
  field,
  row,
  col,
  canEdit,
  heading = false,
}: {
  field: GridField;
  row: TableRow;
  col: Collection;
  canEdit: boolean;
  heading?: boolean;
}) {
  const ink = useInk();
  const n = controlInk(ink);
  const { mutate } = useUpdateRecord();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<unknown>(undefined);
  const value = row.data[field.key];
  const save = (next: unknown) => {
    if (Object.is(next, value) || (next == null && (value == null || value === ""))) return;
    mutate(
      { id: row.id, collectionId: col.id, data: { [field.key]: next } },
      { onError: () => haptic.error() },
    );
  };
  const text = formatValue(value, field);

  if (field.type === "boolean") {
    return (
      <View style={[styles.line, { borderBottomColor: ink.line }]} testID={`record-field-${field.key}`}>
        <Text variant="caption" tone="ink3" style={styles.name} numberOfLines={1}>
          {field.label}
        </Text>
        <Switch
          value={value === true}
          disabled={!canEdit}
          onValueChange={save}
          // Ink, never the app's colour: near-black on the page; on the band's dark, the light ink with a dark thumb.
          trackColor={{ true: n.ink, false: n.surface2 }}
          ios_backgroundColor={n.surface2}
          thumbColor={value === true ? n.bg : undefined}
          accessibilityLabel={field.label}
          testID={`record-switch-${field.key}`}
        />
      </View>
    );
  }

  if (editing) {
    return (
      <View style={[styles.stack, !heading && { borderBottomColor: ink.line, borderBottomWidth: StyleSheet.hairlineWidth }]}>
        {heading ? null : (
          <Text variant="caption" tone="ink3" numberOfLines={1}>
            {field.label}
          </Text>
        )}
        <FieldValueInput
          field={field}
          value={draft === undefined ? value : draft}
          onChange={setDraft}
          onDone={() => {
            setEditing(false);
            if (draft !== undefined) save(draft);
            setDraft(undefined);
          }}
          autoFocus
          testID={`record-input-${field.key}`}
        />
      </View>
    );
  }

  const open = () => {
    if (canEdit) setEditing(true);
  };
  if (heading) {
    return (
      <PressableScale
        onPress={open}
        disabled={!canEdit}
        feedback="opacity"
        accessibilityRole={canEdit ? "button" : "header"}
        accessibilityLabel={text || "Untitled"}
        accessibilityHint={canEdit ? "Edits it" : undefined}
        testID="record-title"
      >
        <Text variant="heading" style={styles.title}>
          {text || "Untitled"}
        </Text>
      </PressableScale>
    );
  }
  const long = isLong(text);
  return (
    <PressableScale
      onPress={open}
      disabled={!canEdit}
      feedback="opacity"
      accessibilityRole={canEdit ? "button" : "text"}
      accessibilityLabel={`${field.label}: ${text || "Empty"}`}
      accessibilityHint={canEdit ? "Edits it" : undefined}
      style={[long ? styles.stack : styles.line, { borderBottomColor: ink.line }]}
      testID={`record-field-${field.key}`}
    >
      <Text variant="caption" tone="ink3" style={long ? null : styles.name} numberOfLines={1}>
        {field.label}
      </Text>
      <Text
        tone={text ? "ink" : "ink3"}
        tabular={field.type === "currency" || field.type === "number"}
        style={long ? null : styles.inline}
        numberOfLines={long ? undefined : 1}
      >
        {text || "Empty"}
      </Text>
    </PressableScale>
  );
}

function DeleteButton({ col, row, onDeleted }: { col: Collection; row: TableRow; onDeleted: () => void }) {
  const remove = useDeleteRecords(col.id);
  const [failed, setFailed] = useState(false);
  const onPress = async () => {
    if (!(await confirmInSheet("Delete Entry", `#${row.seq} leaves ${col.label}.`))) return;
    setFailed(false);
    try {
      await remove.mutateAsync([row.id]);
      haptic.success();
      onDeleted();
    } catch {
      haptic.error();
      setFailed(true);
    }
  };
  return (
    <View style={styles.foot}>
      <PressableScale
        onPress={() => void onPress()}
        feedback="opacity"
        accessibilityRole="button"
        accessibilityLabel="Delete entry"
        disabled={remove.isPending}
        testID="record-delete"
      >
        <Text tone="bad" style={TEXT.heading}>
          Delete
        </Text>
      </PressableScale>
      {failed ? (
        <Text variant="caption" tone="bad" accessibilityRole="alert" testID="record-delete-failed">
          {"Couldn't delete. Check your connection, then try again."}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  sheet: { paddingHorizontal: SPACE.md, paddingTop: SPACE.lg, paddingBottom: SPACE.xl, gap: SPACE.xs },
  loading: { gap: SPACE.sm, paddingTop: SPACE.sm },
  missing: { paddingVertical: SPACE.lg, textAlign: "center" },
  title: { marginBottom: SPACE.sm },
  list: { borderTopWidth: StyleSheet.hairlineWidth },
  line: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  stack: { paddingVertical: SPACE.sm + 2, gap: SPACE.xs, borderBottomWidth: StyleSheet.hairlineWidth },
  name: { flexShrink: 0, maxWidth: "45%" },
  inline: { flex: 1, textAlign: "right" },
  added: { marginTop: SPACE.md },
  foot: { alignItems: "center", gap: SPACE.xs, marginTop: SPACE.lg },
});
