// One table in the Settings view (web SchemaEditor CollectionSchema): its columns, each with its type and options and
// the line voice entries fill it from (tap it to edit; saved empty, the server writes one), "Add Column" (up to
// MAX_FIELDS_PER_TABLE) and Remove. Removing deletes the column's values from every entry and the
// components that cannot work without it, so it asks first and names those components: the same plan the server
// applies (planFieldRemoval), computed here before the person confirms.
import { useState } from "react";
import { AccessibilityInfo, Keyboard, StyleSheet, View } from "react-native";

import { MAX_FIELDS_PER_TABLE } from "@storelah/shared/domain/limits";
import { planFieldRemoval, type ComponentRef } from "@storelah/shared/registry/dependents";
import { FIELD_TYPE_SHORT_LABELS, fieldOptionsSummary } from "@storelah/shared/registry/fields";

import { ApiFailure } from "@/lib/api/client";
import type { AppBundle } from "@/lib/api/queries/apps";
import { useFieldContext, useRemoveColumn } from "@/lib/api/queries/fields";
import { confirmDestructive } from "@/ui/alerts";
import { label } from "@/ui/copy";
import { optionsOf } from "@/lib/validate";
import { Button } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { SPACE, useInk } from "@/ui/tokens";

import { AddColumn } from "./AddColumn";
import { TextField } from "./inputs";

type Collection = AppBundle["collections"][number];
type Field = Collection["fields"][number];

/** What the confirmation says before `field` is removed from `collection`. */
export function removalMessage(
  collection: Pick<Collection, "key" | "label" | "fields">,
  field: Pick<Field, "id" | "key" | "type">,
  components: AppBundle["components"],
): string {
  const refs: ComponentRef[] = components
    .filter((c) => c.valid !== false)
    .map((c) => ({ id: c.id, type: c.type, title: c.title, config: (c.config ?? {}) as Record<string, unknown> }));
  const plan = planFieldRemoval(
    refs,
    collection.key,
    field.key,
    collection.fields.filter((f) => f.id !== field.id),
    field.type,
  );
  const base = `The column and its values are deleted from every entry in ${collection.label}. This can't be undone.`;
  if (plan.remove.length === 0) return base;
  return `${base}\n\nThese need the column and are removed with it: ${plan.remove.map((c) => c.title).join(", ")}.`;
}

/** "Money · MYR", "Choice · Home, Office", "Text". */
export function columnSummary(field: Pick<Field, "type" | "options">): string {
  const options = fieldOptionsSummary({ type: field.type, options: optionsOf(field) });
  return [FIELD_TYPE_SHORT_LABELS[field.type] ?? field.type, options].filter(Boolean).join(" · ");
}

/** The longest context the server keeps (PATCH /api/collections/:id/fields/:fieldId). */
export const CONTEXT_MAX = 200;

/** A column's context, edited in place: the field, Save and Cancel. Saved empty, the server writes one. */
function ContextEditor({
  slug,
  collectionId,
  field,
  onDone,
}: {
  slug: string;
  collectionId: string;
  field: Field;
  onDone: () => void;
}) {
  const save = useFieldContext(slug, collectionId);
  const [text, setText] = useState(field.description);
  const busy = save.isPending;

  const onSave = () => {
    if (busy) return;
    Keyboard.dismiss();
    save.mutate(
      { fieldId: field.id, description: text.trim() },
      {
        onSuccess: () => {
          haptic.success();
          onDone();
        },
        onError: () => haptic.error(),
      },
    );
  };

  const error = save.error
    ? save.error instanceof ApiFailure
      ? save.error.message
      : "Not saved. Check your connection, then try again."
    : null;

  return (
    <View style={styles.editor} testID={`column-${field.key}-context-editor`}>
      <TextField
        label="What goes in it"
        hint="Voice entries fill the column from this. Leave it empty and it will be written for you."
        value={text}
        onChangeText={setText}
        maxLength={CONTEXT_MAX}
        autoFocus
        editable={!busy}
        returnKeyType="done"
        onSubmitEditing={onSave}
        testID={`column-${field.key}-context-input`}
      />
      {error ? (
        <Text variant="label" tone="bad" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <Button label="Cancel" variant="secondary" onPress={onDone} disabled={busy} style={styles.grow} />
        <Button
          label="Save"
          onPress={onSave}
          loading={busy}
          testID={`column-${field.key}-context-save`}
          style={styles.grow}
        />
      </View>
    </View>
  );
}

function ColumnRow({
  slug,
  collectionId,
  field,
  onRemove,
  canRemove,
  editable,
  busy,
}: {
  slug: string;
  collectionId: string;
  field: Field;
  onRemove: () => void;
  canRemove: boolean;
  editable: boolean;
  busy: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const context = field.description.trim();
  if (editing) {
    return <ContextEditor slug={slug} collectionId={collectionId} field={field} onDone={() => setEditing(false)} />;
  }
  return (
    <View style={styles.row} testID={`column-${field.key}`}>
      <View style={styles.grow}>
        <Text numberOfLines={2}>{field.label}</Text>
        <Text variant="caption" tone="ink2" numberOfLines={2}>
          {columnSummary(field)}
        </Text>
        {editable ? (
          <PressableScale
            onPress={() => setEditing(true)}
            accessibilityRole="button"
            accessibilityLabel={context ? `What goes in ${field.label}: ${context}` : `Add what goes in ${field.label}`}
            accessibilityHint="Edit the line voice entries fill this column from"
            testID={`column-${field.key}-context`}
            feedback="opacity"
            style={styles.context}
          >
            <Text variant="caption" tone={context ? "ink2" : "ink3"} numberOfLines={3}>
              {context || "Add what goes in it"}
            </Text>
          </PressableScale>
        ) : context ? (
          <Text variant="caption" tone="ink3" numberOfLines={3} style={styles.context}>
            {context}
          </Text>
        ) : null}
      </View>
      {editable ? (
        <PressableScale
          onPress={onRemove}
          disabled={!canRemove || busy}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${field.label}`}
          accessibilityHint={canRemove ? "Deletes the column and its values" : "A table needs at least one column"}
          accessibilityState={{ disabled: !canRemove || busy, busy }}
          testID={`column-${field.key}-remove`}
          style={styles.remove}
        >
          <Icon name="delete" size={20} tone={canRemove && !busy ? "ink2" : "ink3"} />
        </PressableScale>
      ) : null}
    </View>
  );
}

export function CollectionSchema({
  collection,
  bundle,
  editable,
}: {
  collection: Collection;
  bundle: AppBundle;
  editable: boolean;
}) {
  const slug = bundle.app.slug;
  const remove = useRemoveColumn(slug, collection.id);
  const ink = useInk();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastColumn = collection.fields.length <= 1;
  // A table from before the limit may hold more; it keeps them but cannot get another.
  const full = collection.fields.length >= MAX_FIELDS_PER_TABLE;

  const onRemove = async (field: Field) => {
    setError(null);
    const ok = await confirmDestructive(
      label`Remove “${field.label}”?`,
      removalMessage(collection, field, bundle.components),
      "Remove Column",
      { verbatim: true },
    );
    if (!ok) return;
    remove.mutate(field.id, {
      onSuccess: () => {
        haptic.success();
        AccessibilityInfo.announceForAccessibility(`${field.label} removed`);
      },
      onError: (e) => {
        haptic.error();
        setError(e instanceof ApiFailure ? e.message : "The column was not removed. Try again.");
      },
    });
  };

  return (
    <Card testID={`structure-${collection.key}`} style={styles.card}>
      <View style={styles.head}>
        <View style={styles.grow}>
          <Text variant="heading">{collection.label}</Text>
          {collection.description ? (
            <Text variant="caption" tone="ink2">
              {collection.description}
            </Text>
          ) : null}
        </View>
        {editable && !adding ? (
          <Button
            label="Add Column"
            variant="secondary"
            onPress={() => setAdding(true)}
            disabled={full}
            accessibilityHint={full ? `${MAX_FIELDS_PER_TABLE} columns max` : undefined}
            testID={`structure-${collection.key}-add`}
          />
        ) : null}
      </View>
      {editable && full ? <Text variant="caption" tone="ink3">{`${MAX_FIELDS_PER_TABLE} columns max`}</Text> : null}
      {adding && !full ? <AddColumn slug={slug} collectionId={collection.id} onDone={() => setAdding(false)} /> : null}
      <View>
        {collection.fields.map((f, i) => (
          <View key={f.id}>
            {i > 0 ? <View style={[styles.divider, { backgroundColor: ink.line }]} /> : null}
            <ColumnRow
              slug={slug}
              collectionId={collection.id}
              field={f}
              editable={editable}
              canRemove={!lastColumn}
              busy={remove.isPending && remove.variables === f.id}
              onRemove={() => void onRemove(f)}
            />
          </View>
        ))}
      </View>
      {error ? (
        <Text variant="label" tone="bad" accessibilityRole="alert" testID={`structure-${collection.key}-error`}>
          {error}
        </Text>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: SPACE.md },
  head: { flexDirection: "row", alignItems: "flex-start", gap: SPACE.sm },
  grow: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: SPACE.sm, minHeight: 52, paddingVertical: SPACE.sm },
  remove: { width: 44, height: 44, marginRight: -SPACE.sm, alignItems: "center", justifyContent: "center" },
  divider: { height: StyleSheet.hairlineWidth },
  context: { marginTop: SPACE.xs, alignSelf: "flex-start" },
  editor: { gap: SPACE.md, paddingVertical: SPACE.sm },
  actions: { flexDirection: "row", gap: SPACE.sm },
});
