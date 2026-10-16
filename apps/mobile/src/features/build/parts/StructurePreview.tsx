// The tables the builder proposes (the show_structure tool; web src/components/StructurePreview.tsx), drawn plain and
// read only: per table its name and how many columns, then one row per column with what goes in it, in the template
// pages' wording (shared fieldHint: "choice: chest, back, legs", "number, kg", "amount in RM"). Nothing here links
// anywhere: the app is not built yet. The only way into it is "Open App", once it is (./AppReady.tsx). Under the tables,
// the line that says AI proposed them (./BuildDisclosure.tsx).
import { memo } from "react";
import { StyleSheet, View } from "react-native";

import { asTemplateField, type StructureField } from "@storelah/shared/build/structure";
import { fieldHint } from "@storelah/shared/templates/describe";

import { Text } from "@/ui/Text";
import { COLORS, RADII, SPACE } from "@/ui/tokens";

import { BuildDisclosure } from "./BuildDisclosure";

/** Every choice of a proposal is named: the person is deciding on them. */
const ALL_CHOICES = 8;

/** A proposal as the stream may hand it: a table or column can still be missing its name. */
type Proposed = {
  tables: { name?: string; fields?: (Partial<StructureField> | undefined)[] }[];
};

const columnsLabel = (n: number) => (n === 1 ? "1 column" : `${n} columns`);

function StructurePreviewImpl({ structure, label = "Proposed tables" }: { structure: Proposed; label?: string }) {
  return (
    <View style={styles.root} testID="build-part-structure">
      <Text variant="caption" tone="ink3" accessibilityRole="header" style={styles.label}>
        {label}
      </Text>
      {structure.tables.map((t, ti) => {
        const fields = (t.fields ?? []).filter((f): f is NonNullable<typeof f> & { name: string } => !!f?.name);
        return (
          <View key={`${t.name}-${ti}`} style={styles.table} testID="structure-table">
            <View
              style={styles.head}
              accessible
              accessibilityRole="header"
              accessibilityLabel={`${t.name ?? ""}, ${columnsLabel(fields.length)}`}
            >
              <Text variant="label" numberOfLines={1} style={styles.grow}>
                {t.name ?? ""}
              </Text>
              <Text variant="caption" tone="ink3" tabular>
                {columnsLabel(fields.length)}
              </Text>
            </View>
            {fields.map((f, fi) => {
              const hint = f.type ? fieldHint(asTemplateField({ ...f, type: f.type }), ALL_CHOICES) : "";
              return (
                <View
                  key={`${f.name}-${fi}`}
                  style={[styles.row, fi > 0 ? styles.rule : null]}
                  accessible
                  accessibilityLabel={hint ? `${f.name}, ${hint}` : f.name}
                >
                  <Text variant="body" style={styles.name}>
                    {f.name}
                  </Text>
                  <Text variant="body" tone="ink3" style={styles.grow}>
                    {hint}
                  </Text>
                </View>
              );
            })}
          </View>
        );
      })}
      <BuildDisclosure />
    </View>
  );
}

export const StructurePreview = memo(StructurePreviewImpl);

const styles = StyleSheet.create({
  root: { gap: SPACE.sm },
  label: { paddingHorizontal: 2 },
  table: {
    overflow: "hidden",
    borderRadius: RADII.lg,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.line,
    backgroundColor: COLORS.bg,
  },
  head: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: SPACE.sm + SPACE.xs,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm + 2,
    backgroundColor: COLORS.surface,
  },
  row: { flexDirection: "row", gap: SPACE.sm + SPACE.xs, paddingHorizontal: SPACE.md, paddingVertical: SPACE.sm + 2 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: COLORS.line },
  name: { width: "42%" },
  grow: { flex: 1, minWidth: 0 },
});
