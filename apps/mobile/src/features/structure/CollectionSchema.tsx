// One table in the Settings view (web SchemaEditor CollectionSchema): its columns, each with its type and options,
// "Add Column" (up to MAX_FIELDS_PER_TABLE) and Remove. Removing deletes the column's values from every entry and the
// components that cannot work without it, so it asks first and names those components: the same plan the server
// applies (planFieldRemoval), computed here before the person confirms.
import { useState } from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";

import { MAX_FIELDS_PER_TABLE } from "@storelah/shared/domain/limits";
import { planFieldRemoval, type ComponentRef } from "@storelah/shared/registry/dependents";
import { FIELD_TYPE_SHORT_LABELS, fieldOptionsSummary } from "@storelah/shared/registry/fields";

import { ApiFailure } from "@/lib/api/client";
import type { AppBundle } from "@/lib/api/queries/apps";
import { useRemoveColumn } from "@/lib/api/queries/fields";
import { confirmDestructive } from "@/ui/alerts";
import { label } from "@/ui/copy";
import { optionsOf } from "@/lib/validate";
import { Button } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, SPACE } from "@/ui/tokens";

import { AddColumn } from "./AddColumn";

type Collection = AppBundle["collections"][number];
type Field = Collection["fields"][number];

/** What the confirmation says before `field` is removed from `collection`. */
export function removalMessage(
  collection: Pick<Collection, "key" | "label" | "fields">,
  field: Pick<Field, "id" | "key">,
  components: AppBundle["components"],
): string {
  const refs: ComponentRef[] = components
    .filter((c) => c.valid !== false)
    .map((c) => ({ id: c.id, type: c.type, title: c.title, config: (c.config ?? {}) as Record<string, unknown> }));
  const plan = planFieldRemoval(
    refs,
    collection.key,
    field.key,
    collection.fields.filter((f) => f.id !== field.id).map((f) => f.key),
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

function ColumnRow({
  field,
  onRemove,
  canRemove,
  editable,
  busy,
}: {
  field: Field;
  onRemove: () => void;
  canRemove: boolean;
  editable: boolean;
  busy: boolean;
}) {
  return (
    <View style={styles.row} testID={`column-${field.key}`}>
      <View style={styles.grow}>
        <Text numberOfLines={2}>{field.label}</Text>
        <Text variant="caption" tone="ink2" numberOfLines={2}>
          {columnSummary(field)}
        </Text>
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
            {i > 0 ? <View style={styles.divider} /> : null}
            <ColumnRow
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
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: COLORS.line },
});
