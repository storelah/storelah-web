// Adding a column to a table (web SchemaEditor AddColumn): a name, a type, and what the type needs (a choice's
// options, a number's unit, a money column's currency), plus an optional line that helps voice entries fill it (left
// empty, the server writes one).
// The server checks it all again and answers in its own words (a full table, a missing name).
import { useState } from "react";
import { AccessibilityInfo, Keyboard, StyleSheet, View } from "react-native";

import { FIELD_TYPES, type FieldType } from "@storelah/shared/domain/enums";
import { FIELD_TYPE_SHORT_LABELS } from "@storelah/shared/registry/fields";

import { ApiFailure } from "@/lib/api/client";
import { useAddColumn, type NewColumn } from "@/lib/api/queries/fields";
import { Button } from "@/ui/Button";
import { haptic } from "@/ui/haptics";
import { Text } from "@/ui/Text";
import { RADII, SPACE, useInk } from "@/ui/tokens";

import { OptionPills, TextField } from "./inputs";

const TYPE_OPTIONS = FIELD_TYPES.map((t) => ({ value: t, label: FIELD_TYPE_SHORT_LABELS[t] }));

export type ColumnDraft = {
  label: string;
  type: FieldType;
  choices: string;
  unit: string;
  currency: string;
  description: string;
};

/** The request for a draft: only what its type uses, trimmed; choices split on commas, blanks dropped. */
export function columnRequest(d: ColumnDraft): NewColumn {
  const body: NewColumn = { label: d.label.trim(), type: d.type };
  if (d.type === "select") {
    body.choices = d.choices
      .split(",")
      .map((c) => c.trim())
      .filter(Boolean);
  }
  if (d.type === "number" && d.unit.trim()) body.unit = d.unit.trim();
  if (d.type === "currency") body.currency = d.currency.trim().toUpperCase() || "MYR";
  if (d.description.trim()) body.description = d.description.trim();
  return body;
}

export function AddColumn({ slug, collectionId, onDone }: { slug: string; collectionId: string; onDone: () => void }) {
  const add = useAddColumn(slug, collectionId);
  const ink = useInk();
  const [draft, setDraft] = useState<ColumnDraft>({
    label: "",
    type: "text",
    choices: "",
    unit: "",
    currency: "MYR",
    description: "",
  });
  const set = (patch: Partial<ColumnDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const busy = add.isPending;
  const ready = draft.label.trim().length > 0 && (draft.type !== "select" || draft.choices.trim().length > 0);

  const submit = () => {
    if (!ready || busy) return;
    Keyboard.dismiss();
    add.mutate(columnRequest(draft), {
      onSuccess: () => {
        haptic.success();
        AccessibilityInfo.announceForAccessibility(`${draft.label.trim()} added`);
        onDone();
      },
      onError: () => haptic.error(),
    });
  };

  const error = add.error
    ? add.error instanceof ApiFailure
      ? add.error.message
      : "Check your connection, then try again."
    : null;

  return (
    <View style={[styles.form, { backgroundColor: ink.surface }]} testID="add-column">
      <TextField
        label="Column name"
        value={draft.label}
        onChangeText={(label) => set({ label })}
        placeholder="e.g. Location"
        maxLength={60}
        autoFocus
        editable={!busy}
        returnKeyType="next"
        testID="add-column-name"
      />
      <OptionPills
        label="Type"
        options={TYPE_OPTIONS}
        value={draft.type}
        onChange={(type) => set({ type })}
        disabled={busy}
        testID="add-column-type"
      />
      {draft.type === "select" ? (
        <TextField
          label="Choices, separated by commas"
          value={draft.choices}
          onChangeText={(choices) => set({ choices })}
          placeholder="e.g. Home, Office, Outside"
          editable={!busy}
          testID="add-column-choices"
        />
      ) : null}
      {draft.type === "number" ? (
        <TextField
          label="Unit (optional)"
          value={draft.unit}
          onChangeText={(unit) => set({ unit })}
          placeholder="e.g. kg"
          maxLength={20}
          autoCapitalize="none"
          editable={!busy}
          testID="add-column-unit"
        />
      ) : null}
      {draft.type === "currency" ? (
        <TextField
          label="Currency"
          value={draft.currency}
          onChangeText={(currency) => set({ currency: currency.toUpperCase() })}
          maxLength={3}
          autoCapitalize="characters"
          autoCorrect={false}
          editable={!busy}
          testID="add-column-currency"
        />
      ) : null}
      <TextField
        label="What goes in it (optional)"
        hint="Voice entries fill the column from this. Leave it empty and it will be written for you."
        value={draft.description}
        onChangeText={(description) => set({ description })}
        placeholder="e.g. Where the purchase was made"
        maxLength={200}
        editable={!busy}
        testID="add-column-description"
      />
      {error ? (
        <Text variant="label" tone="bad" accessibilityRole="alert" testID="add-column-error">
          {error}
        </Text>
      ) : null}
      <Text variant="caption" tone="ink3">
        Existing entries get an empty value for it.
      </Text>
      <View style={styles.actions}>
        <Button label="Cancel" variant="secondary" onPress={onDone} disabled={busy} style={styles.grow} />
        <Button
          label="Add Column"
          onPress={submit}
          disabled={!ready}
          loading={busy}
          testID="add-column-submit"
          style={styles.grow}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  form: {
    gap: SPACE.md,
    padding: SPACE.md,
    borderRadius: RADII.md,
    borderCurve: "continuous",
  },
  actions: { flexDirection: "row", gap: SPACE.sm },
  grow: { flex: 1 },
});
