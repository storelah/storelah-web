/** The pure half of a status board (web: KanbanComponent.tsx). */
import type { FieldLike } from "../domain/dto";
import type { RowGroup } from "../records/component-data";
import { formatDate, formatDateTime } from "../format";

/** A date field's value as "14 Oct", a datetime's as "14 Oct, 9:30 am". */
export function kanbanDate(value: unknown, field: Pick<FieldLike, "type">): string {
  if (value == null || value === "") return "";
  const s = String(value);
  return field.type === "datetime" ? formatDateTime(s, false) : formatDate(s, false);
}

/** Entries on the whole board (every group's count, not just the cards returned). */
export const kanbanTotal = (groups: Pick<RowGroup, "count">[]) => groups.reduce((n, g) => n + g.count, 0);
