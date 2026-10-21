// Ticking a to-do off from a widget: the values its done rule writes (records/mark-done.ts flagRule: its done flag and,
// with a doneAtField, when), saved with PATCH /api/records/:id, the same write Home's band makes when it checks a row
// off. The row shows its new state at once (useUpdateRecord's optimistic update) and every card reading the table is
// read again. Without a doneField the widget cannot tick anything: no handler.
import { useCallback, useMemo } from "react";

import { donePatch, flagRule, undonePatch } from "@storelah/shared/records/mark-done";
import type { WidgetConfig } from "@storelah/shared/registry/types/widget";
import type { ItemRow } from "@storelah/shared/widgets/data";

import { useUpdateRecord } from "@/lib/api/queries/records";

export function useTick(cfg: WidgetConfig, collectionId: string): ((item: ItemRow) => void) | undefined {
  const update = useUpdateRecord();
  const { mutate } = update;
  const { doneField, doneAtField } = cfg;
  const rule = useMemo(() => flagRule({ doneField, doneAtField }), [doneField, doneAtField]);
  const tick = useCallback(
    (item: ItemRow) => {
      if (!rule) return;
      const done = !item.done;
      const at = new Date().toISOString();
      mutate({
        id: item.id,
        collectionId,
        data: done ? donePatch(rule, at) : undonePatch(rule),
        item: { done, doneAt: done && rule.atField ? at : null },
      });
    },
    [mutate, collectionId, rule],
  );
  return rule ? tick : undefined;
}
