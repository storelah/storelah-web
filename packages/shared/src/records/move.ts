/**
 * What a row keeps when it moves to another open table of its app, however it moves: the drawer's List (PATCH
 * /api/records/[id] with `collectionId`, src/lib/record-change.ts) or the voice agent (agent/db/write.ts moveRecord), so
 * both write the same row. Its values are remapped onto the new table's fields, what the person changed with the move
 * goes over them, and the new table's add form fills what's still empty, as a new row there would start. So a Work
 * to-do moved to Personal drops its type, and a Personal one moved to Work is a Task. Pure, so the phone can show the
 * move before the server answers.
 */
import type { FieldLike } from "../domain/dto";
import type { FieldType } from "../domain/enums";
import type { Ymd } from "../money/ymd";
import type { TableData } from "../templates/spec";

type MoveField = Pick<FieldLike, "key" | "type" | "options">;

const NUMERIC = new Set<FieldType>(["number", "currency"]);
const DATED = new Set<FieldType>(["date", "datetime"]);
const compatible = (a: FieldType, b: FieldType) => a === b || (NUMERIC.has(a) && NUMERIC.has(b)) || (DATED.has(a) && DATED.has(b));
const filled = (v: unknown) => v != null && v !== "";

/**
 * Re-maps values from one table's fields onto another's: same key and compatible type first, then the first unused
 * source field of a compatible type (an amount stays an amount, a date a date). Select values survive only when the
 * target offers that choice. Everything else is reported as dropped.
 */
function remapData(
  from: readonly MoveField[],
  to: readonly MoveField[],
  data: Readonly<Record<string, unknown>>,
): { data: Record<string, unknown>; dropped: string[] } {
  const out: Record<string, unknown> = {};
  const used = new Set<string>();
  const fits = (src: MoveField, dst: MoveField) => {
    const v = data[src.key];
    if (!filled(v) || !compatible(src.type, dst.type)) return false;
    if (dst.type === "select") return (dst.options.choices ?? []).some((c) => c.value === v);
    return true;
  };
  for (const dst of to) {
    const src = from.find((f) => f.key === dst.key);
    if (src && fits(src, dst)) {
      out[dst.key] = data[src.key];
      used.add(src.key);
    }
  }
  for (const dst of to) {
    if (dst.key in out) continue;
    const src = from.find((f) => !used.has(f.key) && f.type !== "select" && fits(f, dst));
    if (src) {
      out[dst.key] = data[src.key];
      used.add(src.key);
    }
  }
  const dropped = from.filter((f) => !used.has(f.key) && filled(data[f.key])).map((f) => f.key);
  return { data: out, dropped };
}

/**
 * The row `values` (in the fields `from`) becomes in the table `to`: remapped (remapData), then `edits` in `to`'s fields
 * over it (a null or "" clears one), then for each field of `to`'s add form still empty, its default ("today" is
 * `today`). `dropped` names the old values with no place.
 */
export function movedRow(
  from: readonly MoveField[],
  to: { fields: readonly MoveField[]; data?: Pick<TableData, "add"> | null },
  values: Readonly<Record<string, unknown>>,
  today: Ymd,
  edits: Readonly<Record<string, unknown>> = {},
): { data: Record<string, unknown>; dropped: string[] } {
  const { data, dropped } = remapData(from, to.fields, values);
  for (const [key, value] of Object.entries(edits)) {
    if (!to.fields.some((f) => f.key === key)) continue;
    if (filled(value)) data[key] = value;
    else delete data[key];
  }
  for (const add of to.data?.add?.fields ?? []) {
    if (add.default === undefined || filled(data[add.field]) || !to.fields.some((f) => f.key === add.field)) continue;
    data[add.field] = add.default === "today" ? today : add.default;
  }
  return { data, dropped };
}
