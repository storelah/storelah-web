/** The pure half of a status board (web: KanbanComponent.tsx). */
import type { FieldLike } from "../domain/dto";
import type { RowGroup } from "../records/component-data";
import { MONTHS, formatDateTime } from "../format";

/** A date field's value as "14 Oct", a datetime's as "14 Oct, 9:30 am". */
export function kanbanDate(value: unknown, field: Pick<FieldLike, "type">): string {
  if (value == null || value === "") return "";
  const s = String(value);
  if (field.type === "datetime") return formatDateTime(s, false);
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}` : s;
}

/** Entries on the whole board (every group's count, not just the cards returned). */
export const kanbanTotal = (groups: Pick<RowGroup, "count">[]) => groups.reduce((n, g) => n + g.count, 0);
