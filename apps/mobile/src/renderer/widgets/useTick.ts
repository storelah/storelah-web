// Ticking a to-do off from a widget: the values its done rule writes (records/mark-done.ts flagRule: its done flag and,
// with a doneAtField, when), saved with PATCH /api/records/:id, the same write Home's band makes when it checks a row
// off. The row shows its new state at once (useUpdateRecord's optimistic update) and every card reading the table is
// read again. Without a doneField the widget cannot tick anything: no handler. The row's own ring confirms a tick
// before it runs (TaskRow); `marking` is what VoiceOver says meanwhile ("Marking Done, tap to cancel").
import { useCallback, useMemo } from "react";

import {
  doneAtNow,
  donePatch,
  flagItem,
  flagRule,
  markingLabel,
  undonePatch,
} from "@storelah/shared/records/mark-done";
import type { WidgetConfig } from "@storelah/shared/registry/types/widget";
import type { ItemRow } from "@storelah/shared/widgets/data";

import { useUpdateRecord } from "@/lib/api/queries/records";

export function useTick(
  cfg: WidgetConfig,
  col: { id: string; fields: readonly { key: string; type: string }[] },
): { tick?: (item: ItemRow) => void; marking?: string } {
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
      mutate({ id: item.id, collectionId, data, item: flagItem(rule, data), intent: "tick" });
    },
    [mutate, collectionId, rule],
  );
  return rule ? { tick, marking: markingLabel(rule) } : {};
}
