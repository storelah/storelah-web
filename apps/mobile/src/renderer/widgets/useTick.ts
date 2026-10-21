// Ticking a to-do off from a widget: the fields completionPatch writes (its done flag and, with a doneAtField, when),
// saved with PATCH /api/records/:id. The row shows its new state at once (useUpdateRecord's optimistic update) and
// every card reading the table is read again. Without a doneField the widget cannot tick anything: no handler.
import { useCallback } from "react";

import type { WidgetConfig } from "@storelah/shared/registry/types/widget";
import type { ItemRow } from "@storelah/shared/widgets/data";
import { completionPatch } from "@storelah/shared/widgets/derive";

import { useUpdateRecord } from "@/lib/api/queries/records";

export function useTick(cfg: WidgetConfig, collectionId: string): ((item: ItemRow) => void) | undefined {
  const update = useUpdateRecord();
  const { mutate } = update;
  const { doneField, doneAtField } = cfg;
  const tick = useCallback(
    (item: ItemRow) => {
      if (!doneField) return;
      const done = !item.done;
      const at = new Date().toISOString();
      mutate({
        id: item.id,
        collectionId,
        data: completionPatch(done, at, { doneField, doneAtField }),
        item: { done, doneAt: done && doneAtField ? at : null },
      });
    },
    [mutate, collectionId, doneField, doneAtField],
  );
  return doneField ? tick : undefined;
}
