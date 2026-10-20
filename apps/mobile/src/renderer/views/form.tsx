// form (web FormComponent.tsx): the inputs for a collection's fields (the form's own subset and order, else every
// field) posting one entry to POST /api/records. The entry is checked here first with the shared coercing validator
// (lib/validate.ts: blanks dropped, an empty entry refused, dates that default to now filled), so a mistake shows under
// its field at once; the server checks again and its answer lands on the same inline errors. Standalone it is a card;
// a table embeds it under its "Add entry" button.
import { useCallback, useRef, useState } from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";

import { labelBesides } from "@storelah/shared/render/titles";
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf, FormConfig } from "@storelah/shared/registry/components";

import { ApiFailure } from "@/lib/api/client";
import { useAddRecord } from "@/lib/api/queries/records";
import { checkEntry, fieldErrors, type RawValue } from "@/lib/validate";
import { Button } from "@/ui/Button";
import { haptic } from "@/ui/haptics";
import { Text } from "@/ui/Text";
import { SPACE } from "@/ui/tokens";

import { CardTitle } from "../CardParts";
import { ColorCard, fillOf } from "../ColorCard";
import { FieldInput } from "../FieldInput";
import { defineView, type Collection, type ViewProps } from "./view";

/** The fields a form shows: its own subset in its order (unknown keys skipped), else every field. */
export function formFields(config: Pick<FormConfig, "fields">, col: Pick<Collection, "fields">) {
  if (!config.fields) return col.fields;
  return config.fields
    .map((k) => col.fields.find((f) => f.key === k))
    .filter((f): f is Collection["fields"][number] => f !== undefined);
}

type Errors = { fields: Record<string, string>; message: string | null };
const NO_ERRORS: Errors = { fields: {}, message: null };

export function EntryForm({
  config,
  col,
  today,
  onSaved,
  testID = "entry-form",
}: {
  config: FormConfig;
  col: Collection;
  /** The server's day, for dates that default to today. */
  today: string;
  /** After a save; without it the form says "Saved." in place. */
  onSaved?: () => void;
  testID?: string;
}) {
  const fields = formFields(config, col);
  const values = useRef<Record<string, RawValue>>({});
  // Remounts every input after a save, so the uncontrolled inputs start empty again.
  const [round, setRound] = useState(0);
  const [errors, setErrors] = useState<Errors>(NO_ERRORS);
  const [saved, setSaved] = useState(false);
  const add = useAddRecord();

  // Stable, so the memoised inputs never re-render for it; writes land in the ref, never in state.
  const onChange = useCallback((key: string, value: RawValue) => {
    values.current[key] = value;
  }, []);

  const fail = (e: Errors) => {
    setErrors(e);
    haptic.error();
  };

  const submit = async () => {
    setSaved(false);
    // Checked against every field of the table, as the server does: a date the form leaves out still defaults to now.
    const check = checkEntry(col.fields, values.current, { today });
    if (!check.ok) return fail({ fields: check.fields, message: check.message });
    setErrors(NO_ERRORS);
    try {
      await add.mutateAsync({ collectionId: col.id, data: check.data });
    } catch (e) {
      if (e instanceof ApiFailure && e.errors.length > 0) return fail(fieldErrors(col.fields, e.errors));
      return fail({ fields: {}, message: e instanceof Error ? e.message : "The entry was not saved. Try again." });
    }
    haptic.success();
    values.current = {};
    setRound((r) => r + 1);
    AccessibilityInfo.announceForAccessibility("Entry added");
    if (onSaved) onSaved();
    else setSaved(true);
  };

  return (
    <View style={styles.form} testID={testID}>
      <View key={round} style={styles.fields}>
        {fields.map((f) => (
          <FieldInput
            key={f.id}
            field={f}
            onChange={onChange}
            today={today}
            error={errors.fields[f.key]}
            editable={!add.isPending}
            testID={`${testID}-${f.key}`}
          />
        ))}
      </View>
      {errors.message ? (
        <Text variant="caption" tone="bad" accessibilityRole="alert" testID={`${testID}-error`}>
          {errors.message}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <Button
          label={config.submitLabel ?? "Add"}
          // The schema's own submit label is the app's copy, shown as its builder wrote it.
          verbatim={config.submitLabel != null}
          onPress={() => void submit()}
          loading={add.isPending}
          disabled={fields.length === 0}
          testID={`${testID}-submit`}
          style={styles.submit}
        />
        {saved ? (
          <Text variant="caption" tone="ok" testID={`${testID}-saved`}>
            Saved.
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function FormView({ ctx }: ViewProps<ConfigOf<"form">, ComponentDataByType["form"]>) {
  return (
    <ColorCard testID={`card-${ctx.componentId}`} fill={fillOf(ctx.config, ctx.colors)}>
      <CardTitle title={ctx.title} hint={labelBesides(ctx.col.label, ctx.title)} />
      <EntryForm config={ctx.config} col={ctx.col} today={ctx.today} testID={`form-${ctx.componentId}`} />
    </ColorCard>
  );
}

export const formView = defineView("form", {
  skeleton: () => ({ lines: 3 }),
  Render: FormView,
});

const styles = StyleSheet.create({
  form: { gap: SPACE.md },
  fields: { gap: SPACE.md },
  actions: { flexDirection: "row", alignItems: "center", gap: SPACE.md },
  submit: { minWidth: 120 },
});
