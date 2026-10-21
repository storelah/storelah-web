// Ticking a to-do off from a widget: the values its done rule writes (records/mark-done.ts flagRule: its done flag and,
// with a doneAtField, when), saved with PATCH /api/records/:id, the same write Home's band makes when it checks a row
// off. The row shows its new state at once (useUpdateRecord's optimistic update) and every card reading the table is
// read again. Without a doneField the widget cannot tick anything: no handler.
import { useCallback, useMemo } from "react";

import { doneAtNow, donePatch, flagRule, undonePatch } from "@storelah/shared/records/mark-done";
import type { WidgetConfig } from "@storelah/shared/registry/types/widget";
import type { ItemRow } from "@storelah/shared/widgets/data";

import { useUpdateRecord } from "@/lib/api/queries/records";

export function useTick(
  cfg: WidgetConfig,
  col: { id: string; fields: readonly { key: string; type: string }[] },
): ((item: ItemRow) => void) | undefined {
  const update = useUpdateRecord();
  const { mutate } = update;
  const { doneField, doneAtField } = cfg;
  const collectionId = col.id;
  const { fields } = col;
  // Typed by the table: a date done-at field takes the day only.
  const rule = useMemo(() => flagRule({ doneField, doneAtField }, fields), [doneField, doneAtField, fields]);
  const tick = useCallback(
    (item: ItemRow) => {
      if (!rule) return;
      const done = !item.done;
      const data = done ? donePatch(rule, doneAtNow()) : undonePatch(rule);
      const at = rule.atField ? data[rule.atField] : null;
      mutate({
        id: item.id,
        collectionId,
        data,
        item: { done, doneAt: done && typeof at === "string" ? at : null },
      });
    },
    [mutate, collectionId, rule],
  );
  return rule ? tick : undefined;
}
