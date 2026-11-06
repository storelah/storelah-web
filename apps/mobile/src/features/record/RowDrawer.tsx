// A row of a template's table, in its drawer (README "Drawers", `poc.html` SHEETS): the add and edit forms, fields from
// `data.add`; a row the app added, read only with "It was a different amount"; and a locked table's row, read only with
// "Fix this row" and "Delete". A card opens an entry by its id (EntryDrawer). Other apps keep RecordSheet.
import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { pmOf, shownOf, shownStart } from "@storelah/shared/money/calendar";
import type { CommandFacts, LockedTable } from "@storelah/shared/money/commands";
import { countsIn, lockedRowSheet, openChange, rowGot } from "@storelah/shared/money/draft";
import { rm as rmSen } from "@storelah/shared/money/values";
import { dayMonth, type Ymd } from "@storelah/shared/money/ymd";
import { shownValue, tableDataOf, type TableField } from "@storelah/shared/templates/data-view";
import type { TableData, TemplateEngine, TemplateSetup } from "@storelah/shared/templates/spec";

import { useFlowToast } from "@/features/numbers/FlowToast";
import { useNumbersDraft } from "@/features/numbers/draft";
import {
  AmountField,
  ChipField,
  DateField,
  DeleteWord,
  Drawer,
  Field,
  FilledInput,
  ReadOnlyField,
} from "@/features/setup/Drawer";
import { Cta, Hint } from "@/features/setup/parts";
import { failureText } from "@/lib/api/client";
import type { AppBundle } from "@/lib/api/queries/apps";
import { useAppBundle } from "@/lib/api/queries/apps";
import { useMoneyFacts, useNumbers } from "@/lib/api/queries/money";
import { useAddRecord, useDeleteRecords, useRestoreRecords, useUpdateRecord } from "@/lib/api/queries/records";
import { useRecordRow, type TableRow } from "@/lib/api/queries/rows";
import { useSession } from "@/lib/auth/session";
import { LINKS } from "@/lib/links";
import { editedWord, isoInAppZone } from "@/renderer/tree/days";
import type { Collection } from "@/renderer/views";
import { tintRows } from "@/store/tinted";
import { Banner } from "@/ui/Banner";
import { haptic } from "@/ui/haptics";

export type DrawerTarget = { kind: "add" } | { kind: "row"; id: string };

type Frozen = { engine?: TemplateEngine; setup?: TemplateSetup };

/** Which of the engine's locked tables this is, or null for an open one. */
function lockedTableOf(col: Collection, engine: TemplateEngine | undefined): LockedTable | null {
  if (col.writePolicy !== "locked") return null;
  return engine?.tables.plan === col.key ? "plan" : "commitments";
}

const fieldOf = (col: Collection, key: string) => col.fields.find((f) => f.key === key) as TableField | undefined;
const lastEdited = (row: TableRow) => (row.updatedAt ? editedWord(isoInAppZone(row.updatedAt)) : "");

/** Takes a typed row out, saying so with an Undo. */
export function useRemoveRow(col: Collection) {
  const remove = useDeleteRecords(col.id);
  const restore = useRestoreRecords(col.id);
  const say = useFlowToast((s) => s.say);
  return {
    pending: remove.isPending,
    remove: async (id: string) => {
      try {
        const { batchId } = await remove.mutateAsync([id]);
        haptic.success();
        say("Deleted", () => {
          restore.mutateAsync(batchId).catch((e: unknown) => say(failureText(e)));
        });
      } catch (e) {
        haptic.error();
        say(failureText(e));
      }
    },
  };
}

/** The drawer for `target`, on `col`. It reads the row from its table's pages, so an edit anywhere shows at once. */
export function RowDrawer({
  bundle,
  col,
  target,
  canEdit,
  onClose,
}: {
  bundle: AppBundle;
  col: Collection;
  target: DrawerTarget;
  canEdit: boolean;
  onClose: () => void;
}) {
  const config = bundle.app.config as Frozen | null | undefined;
  const data = tableDataOf(bundle.app.config)[col.key];
  const slug = bundle.app.slug;
  const money = useMoneyFacts(slug, { enabled: !!config?.engine });
  const facts = money.data ?? null;
  if (!data) return null;
  if (target.kind === "add") {
    return <EntrySheet slug={slug} col={col} data={data} today={bundle.today} facts={facts} onClose={onClose} />;
  }
  return (
    <RowSheet
      key={target.id}
      slug={slug}
      col={col}
      data={data}
      id={target.id}
      today={bundle.today}
      facts={facts}
      canEdit={canEdit}
      config={config}
      factsFailed={money.isError}
      onRetry={() => void money.refetch()}
      onClose={onClose}
    />
  );
}

/** An entry a card opened by its id (`openRow`: a calendar day's spent rows), in its table's drawer. */
export function EntryDrawer({
  slug,
  table,
  id,
  onClose,
}: {
  slug: string;
  /** Its table's key. */
  table: string;
  id: string;
  onClose: () => void;
}) {
  const { data: bundle } = useAppBundle(slug);
  const { state } = useSession();
  const col = bundle?.collections.find((c) => c.key === table);
  if (!bundle || !col) return null;
  return (
    <RowDrawer bundle={bundle} col={col} target={{ kind: "row", id }} canEdit={state === "ready"} onClose={onClose} />
  );
}

function RowSheet({
  slug,
  col,
  data,
  id,
  today,
  facts,
  canEdit,
  config,
  factsFailed,
  onRetry,
  onClose,
}: {
  slug: string;
  col: Collection;
  data: TableData;
  id: string;
  today: Ymd;
  facts: CommandFacts | null;
  canEdit: boolean;
  config: Frozen | null | undefined;
  /** The app's numbers didn't load (offline, or the server failed). */
  factsFailed: boolean;
  onRetry: () => void;
  onClose: () => void;
}) {
  const { row, error, missing, retry } = useRecordRow(col.id, id);
  const [different, setDifferent] = useState(false);
  const locked = lockedTableOf(col, config?.engine);
  // Until the row is found it says why it can't open yet: a card opens an entry its table's pages may not hold yet. A
  // locked row also waits for the app's numbers.
  if (!row || (locked && !facts)) {
    return (
      <Drawer title={col.label} onClose={onClose} testID="row-drawer">
        {error || (locked && factsFailed) ? (
          <Banner
            tone="bad"
            title="This did not load"
            message="Check your connection, then try again."
            action={{ label: "Try Again", onPress: error ? retry : onRetry }}
          />
        ) : missing ? (
          <Hint text="This row is not here any more." center testID="row-drawer-missing" />
        ) : (
          <Hint text="Loading this row…" center testID="row-drawer-loading" />
        )}
      </Drawer>
    );
  }
  if (locked && facts) {
    return (
      <LockedSheet
        slug={slug}
        table={locked}
        id={id}
        facts={facts}
        canEdit={canEdit}
        config={config}
        onClose={onClose}
      />
    );
  }
  if (row.source === "app" || !canEdit) {
    if (different && facts) return <DifferentAmount slug={slug} id={id} facts={facts} onClose={onClose} />;
    return (
      <ReadOnlyRow
        col={col}
        data={data}
        row={row}
        onDifferent={row.source === "app" && canEdit ? () => setDifferent(true) : undefined}
        onClose={onClose}
      />
    );
  }
  return <EntrySheet slug={slug} col={col} data={data} row={row} today={today} facts={facts} onClose={onClose} />;
}

/** The value a form opens on: the row's, its absolute value for an amount, or the field's default. */
function opening(
  field: TableField | undefined,
  add: NonNullable<TableData["add"]>["fields"][number],
  row: TableRow | undefined,
  today: Ymd,
): string {
  const value = row?.data[add.field];
  if (field?.type === "currency") {
    if (typeof value !== "number") return "";
    const n = Math.abs(value);
    return add.int && Number.isInteger(n) ? String(n) : n.toFixed(2);
  }
  if (value != null) return String(value);
  if (row) return "";
  return add.default === "today" ? today : add.default == null ? "" : String(add.default);
}

/** Add a spend, Edit spend, Add money in, Edit money in: what `data.add` lists. */
function EntrySheet({
  slug,
  col,
  data,
  row,
  today,
  facts,
  onClose,
}: {
  slug: string;
  col: Collection;
  data: TableData;
  row?: TableRow;
  today: Ymd;
  facts: CommandFacts | null;
  onClose: () => void;
}) {
  const add = data.add!;
  const say = useFlowToast((s) => s.say);
  const create = useAddRecord();
  const update = useUpdateRecord();
  const { remove, pending } = useRemoveRow(col);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(add.fields.map((f) => [f.field, opening(fieldOf(col, f.field), f, row, today)])),
  );
  const [problem, setProblem] = useState<{ field: string; text: string } | null>(null);
  const set = (key: string, value: string) => {
    setProblem(null);
    setValues((v) => ({ ...v, [key]: value }));
  };
  const floor = facts ? shownStart(facts.state, 0) : null;
  const signed = col.signedFieldKey;
  const negative = !!row && !!signed && typeof row.data[signed] === "number" && (row.data[signed] as number) < 0;

  const check = (): { field: string; text: string } | null => {
    for (const f of add.fields) {
      const field = fieldOf(col, f.field);
      const value = values[f.field] ?? "";
      if (field?.type === "currency") {
        const n = Number(value);
        const least = f.min ?? 0;
        const most = typeof f.max === "number" ? f.max : Infinity;
        if (value === "" || !Number.isFinite(n) || n > most || (f.min == null ? n <= 0 : n < least))
          return {
            field: f.field,
            text: f.int ? "Enter an amount in ringgit." : `Enter an amount up to RM ${most.toLocaleString("en")}.`,
          };
      } else if (field?.type === "date") {
        if (!value) return { field: f.field, text: "Pick the day it came in." };
        if (f.max === "today" && value > today) return { field: f.field, text: "Pick today or an earlier day." };
        if (floor && value < floor) return { field: f.field, text: `Pick ${dayMonth(floor)} or later.` };
      } else if (!value.trim()) {
        return { field: f.field, text: "Say what it was." };
      }
    }
    return null;
  };

  const save = async () => {
    const wrong = check();
    if (wrong) {
      setProblem(wrong);
      haptic.error();
      return;
    }
    const body: Record<string, unknown> = {};
    for (const f of add.fields) {
      const field = fieldOf(col, f.field);
      const value = values[f.field] ?? "";
      if (field?.type === "currency") body[f.field] = (negative && f.field === signed ? -1 : 1) * Number(value);
      else body[f.field] = field?.type === "text" ? value.trim() : value;
    }
    // A form with no date of its own files for today, by the server's clock.
    const dated = col.dateFieldKey && add.fields.some((f) => f.field === col.dateFieldKey);
    if (!row && col.dateFieldKey && !dated) body[col.dateFieldKey] = today;
    const dateValue = dated ? values[col.dateFieldKey!] : null;
    const earlier = dateValue && facts ? countsIn(facts, dateValue) : null;
    try {
      if (row) {
        await update.mutateAsync({ id: row.id, collectionId: col.id, data: body });
        tintRows([row.id]);
      } else {
        const made = await create.mutateAsync({ collectionId: col.id, data: body });
        tintRows([made.id]);
      }
      haptic.success();
      onClose();
      say(earlier ? `Saved. Counts in ${earlier}` : row && !dated ? "Saved" : `Saved to ${col.label}`);
    } catch (e) {
      haptic.error();
      setProblem({ field: "", text: failureText(e) });
    }
  };

  return (
    <Drawer title={row ? add.editTitle : add.title} onClose={onClose} testID="row-drawer">
      {add.fields.map((f) => {
        const field = fieldOf(col, f.field);
        const label = f.label ?? field?.label ?? f.field;
        const value = values[f.field] ?? "";
        const bad = problem?.field === f.field;
        if (field?.type === "currency") {
          return (
            <Field key={f.field} label={negative && f.field === signed ? "Taken off" : label}>
              <AmountField
                digits={value}
                onChange={(next) => set(f.field, next)}
                decimal={!f.int || value.includes(".")}
                placeholder={f.placeholder}
                bad={bad}
                testID={`row-${f.field}`}
              />
            </Field>
          );
        }
        if (field?.type === "select") {
          return (
            <ChipField
              key={f.field}
              label={label}
              options={field.options.choices ?? []}
              value={value}
              onChange={(next) => set(f.field, next)}
              testID={`row-${f.field}`}
            />
          );
        }
        if (field?.type === "date") {
          return (
            <DateField
              key={f.field}
              label={label}
              value={value || null}
              around={today}
              onChange={(next) => set(f.field, next ?? "")}
              bad={bad}
              testID={`row-${f.field}`}
            />
          );
        }
        return (
          <Field key={f.field} label={label}>
            <FilledInput
              value={value}
              onChangeText={(next) => set(f.field, next)}
              maxLength={32}
              placeholder={f.placeholder}
              autoComplete="off"
              // A new row starts typing. An opened one is often only being read, so its keyboard waits for a tap.
              autoFocus={!row && f === add.fields[0]}
              bad={bad}
              accessibilityLabel={label}
              testID={`row-${f.field}`}
            />
          </Field>
        );
      })}
      {row ? <ReadOnlyField label="Last edited" value={lastEdited(row)} testID="row-edited" /> : null}
      <Hint text={problem?.text ?? ""} bad testID="row-hint" />
      <Cta
        label="Save"
        paper
        loading={create.isPending || update.isPending}
        onPress={() => void save()}
        testID="row-save"
      />
      {row ? (
        <DeleteWord
          disabled={pending}
          onPress={() => {
            onClose();
            void remove(row.id);
          }}
          testID="row-delete"
        />
      ) : null}
    </Drawer>
  );
}

/** A row the app added: it can only be read, and added to. A read-only session reads any row here. */
function ReadOnlyRow({
  col,
  data,
  row,
  onDifferent,
  onClose,
}: {
  col: Collection;
  data: TableData;
  row: TableRow;
  onDifferent?: () => void;
  onClose: () => void;
}) {
  const rows = (data.add?.fields ?? []).map((f) => {
    const field = fieldOf(col, f.field);
    const label = f.label ?? field?.label ?? f.field;
    return [label, field ? shownValue(field, row.data[f.field]) : ""] as const;
  });
  const showsWho = data.columns.some((c) => "meta" in c);
  return (
    <Drawer title={col.label} onClose={onClose} testID="row-drawer">
      {rows.map(([label, value]) => (
        <ReadOnlyField key={label} label={label} value={value} />
      ))}
      {showsWho ? <ReadOnlyField label="Added by" value={row.source === "app" ? "The app" : "You"} /> : null}
      <ReadOnlyField label="Last edited" value={lastEdited(row)} testID="row-edited" />
      {onDifferent ? (
        <Cta label="It was a different amount" paper onPress={onDifferent} testID="row-different" />
      ) : null}
    </Drawer>
  );
}

/** What did you get? A one-off goes in beside the row, and the row itself stays as it is. */
function DifferentAmount({
  slug,
  id,
  facts,
  onClose,
}: {
  slug: string;
  id: string;
  facts: CommandFacts;
  onClose: () => void;
}) {
  const numbers = useNumbers(slug);
  const say = useFlowToast((s) => s.say);
  const [digits, setDigits] = useState("");
  const [what, setWhat] = useState("");
  const [problem, setProblem] = useState<{ field: string; text: string } | null>(null);
  const save = () => {
    if (digits === "") return setProblem({ field: "amount", text: "Enter what you got." });
    if (!what.trim()) return setProblem({ field: "what", text: "Say what it was for." });
    numbers.mutate(
      { kind: "differentAmount", rowId: id, got: Number(digits) * 100, what: what.trim() },
      {
        onSuccess: (res) => {
          haptic.success();
          onClose();
          say(res.changed ? "Saved" : "Nothing changed");
        },
        onError: (e) => {
          haptic.error();
          setProblem({ field: "", text: failureText(e) });
        },
      },
    );
  };
  return (
    <Drawer title="What did you get?" onClose={onClose} testID="row-different-sheet">
      <Field label="Amount">
        <AmountField
          digits={digits}
          onChange={(next) => {
            setProblem(null);
            setDigits(next);
          }}
          placeholder={rmSen(rowGot(facts, id))}
          bad={problem?.field === "amount"}
          testID="row-got"
        />
      </Field>
      <Field label="What for">
        <FilledInput
          value={what}
          onChangeText={(next) => {
            setProblem(null);
            setWhat(next);
          }}
          maxLength={32}
          placeholder="Unpaid leave"
          autoComplete="off"
          bad={problem?.field === "what"}
          accessibilityLabel="What for"
          testID="row-got-what"
        />
      </Field>
      <Hint text={problem?.text ?? ""} bad testID="row-got-hint" />
      <Cta label="Save" paper loading={numbers.isPending} onPress={save} testID="row-got-save" />
    </Drawer>
  );
}

/** A locked table's row: read only, with "Fix this row" and "Delete", and what deleting it does. */
function LockedSheet({
  slug,
  table,
  id,
  facts,
  canEdit,
  config,
  onClose,
}: {
  slug: string;
  table: LockedTable;
  id: string;
  facts: CommandFacts;
  canEdit: boolean;
  config: Frozen | null | undefined;
  onClose: () => void;
}) {
  const router = useRouter();
  const numbers = useNumbers(slug);
  const say = useFlowToast((s) => s.say);
  const open = useNumbersDraft((s) => s.open);
  const [error, setError] = useState("");
  const sheet = lockedRowSheet(facts, table, id);
  if (!sheet) return null;

  const fix = () => {
    onClose();
    const base = openChange(facts);
    if (table === "commitments") {
      open(slug, base, ["fix"], id);
      router.push(LINKS.numbers(slug, "fix"));
      return;
    }
    const row = facts.plan.find((p) => p.id === id)!;
    const step = config?.setup?.steps.find((s) => s.kind === "percent")?.id ?? "keep";
    const started = shownOf(facts.state, row.from) <= facts.today || pmOf(facts.state, row.from) === null;
    open(slug, { ...base, keep: row.keep }, started ? [step] : [step, "when"], id);
    router.push(LINKS.numbers(slug, step));
  };
  const remove = () => {
    numbers.mutate(
      { kind: "deleteRow", table, id },
      {
        onSuccess: () => {
          haptic.success();
          onClose();
          say("Deleted", () => {
            numbers.mutateAsync({ kind: "restoreRow", table, id }).catch((e: unknown) => say(failureText(e)));
          });
        },
        onError: (e) => {
          haptic.error();
          setError(failureText(e));
        },
      },
    );
  };
  return (
    <Drawer title={sheet.title} onClose={onClose} testID="row-drawer">
      {sheet.rows.map(([label, value]) => (
        <ReadOnlyField key={label} label={label} value={value} />
      ))}
      {canEdit ? (
        <>
          <Cta label="Fix this row" paper onPress={fix} testID="row-fix" />
          {sheet.canDelete ? (
            <View>
              <DeleteWord disabled={numbers.isPending} onPress={remove} testID="row-delete" />
              <Hint text={error || sheet.note} bad={!!error} center testID="row-delete-note" />
            </View>
          ) : null}
        </>
      ) : null}
    </Drawer>
  );
}
