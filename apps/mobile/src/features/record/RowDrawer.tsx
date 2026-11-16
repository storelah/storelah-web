// A row of a template's table, in its drawer (README "Drawers", `poc.html` SHEETS): the add and edit forms, fields from
// `data.add`; a row the app added, read only with "It was a different amount"; and a locked table's row, read only with
// "Fix this row" and "Delete". A card opens an entry by its id, and Home's "Add a spend" the add form, by the table's key
// (EntryDrawer). Other apps keep RecordSheet.
import { useRouter } from "expo-router";
import { useState, type ComponentProps } from "react";
import { StyleSheet, View } from "react-native";

import { pmOf, shownOf, shownStart } from "@storelah/shared/money/calendar";
import type { CommandFacts, LockedTable } from "@storelah/shared/money/commands";
import { countsIn, lockedRowSheet, openChange, rowGot } from "@storelah/shared/money/draft";
import { rm as rmSen } from "@storelah/shared/money/values";
import { dayMonth, type Ymd } from "@storelah/shared/money/ymd";
import { listsOf, shownValue, tableDataOf, type TableField } from "@storelah/shared/templates/data-view";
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
  WhenField,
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
import { Skeleton } from "@/ui/Skeleton";

export type DrawerTarget = { kind: "add" } | { kind: "row"; id: string };

type Frozen = { engine?: TemplateEngine; setup?: TemplateSetup };

/** Which of the engine's locked tables this is, or null for an open one. */
function lockedTableOf(col: Collection, engine: TemplateEngine | undefined): LockedTable | null {
  if (col.writePolicy !== "locked") return null;
  return engine?.tables.plan === col.key ? "plan" : "commitments";
}

const fieldOf = (col: Collection, key: string) => col.fields.find((f) => f.key === key) as TableField | undefined;
/** The most letters a text field takes, unless its form says otherwise. */
const TEXT_MAX = 32;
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

/**
 * The drawer for `target`, on `col`. It reads the row from its table's cached reads, so an edit anywhere shows at once,
 * else by its id (useRecordRow).
 */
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
  const cols = listCols(bundle, col);
  const lists = cols ? { cols, data: tableDataOf(bundle.app.config) } : null;
  if (target.kind === "add") {
    return (
      <EntrySheet
        slug={slug}
        col={col}
        data={data}
        today={bundle.today}
        facts={facts}
        lists={lists}
        onClose={onClose}
      />
    );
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
      lists={lists}
      factsFailed={money.isError}
      onRetry={() => void money.refetch()}
      onClose={onClose}
    />
  );
}

/**
 * A table's drawer, by the app's slug and the table's key, opened from outside the app page: an entry a card opened by
 * its id (`openRow`: a calendar day's spent rows), or the add form (Home's "Add a spend").
 */
export function EntryDrawer({
  slug,
  table,
  target,
  title,
  onClose,
}: {
  slug: string;
  /** Its table's key. */
  table: string;
  target: DrawerTarget;
  /** What it's called until the app has loaded: the words that opened it ("Add a spend"). */
  title?: string;
  onClose: () => void;
}) {
  const bundle = useAppBundle(slug);
  const { state } = useSession();
  const col = bundle.data?.collections.find((c) => c.key === table);
  if (bundle.data && col) {
    return <RowDrawer bundle={bundle.data} col={col} target={target} canEdit={state === "ready"} onClose={onClose} />;
  }
  // Opened before the app has loaded (Home's cards read no app), it opens at once: its form's shape while the app is on
  // its way, Try Again if it failed.
  return (
    <Drawer title={title ?? ""} onClose={onClose} testID="row-drawer">
      {bundle.isError ? (
        <Banner
          tone="bad"
          title="This did not load"
          message="Check your connection, then try again."
          action={{ label: "Try Again", onPress: () => void bundle.refetch() }}
          testID="row-drawer-error"
        />
      ) : bundle.data ? (
        <Hint text="This list is not here any more." center testID="row-drawer-missing" />
      ) : (
        <FormSkeleton />
      )}
    </Drawer>
  );
}

/** The add form's shape while its app loads: three fields, each a label over its box. */
function FormSkeleton() {
  return (
    <View style={styles.skeleton} testID="row-drawer-loading">
      {[0.3, 0.45, 0.25].map((w) => (
        <View key={w} style={styles.skeletonField}>
          <Skeleton width={`${w * 100}%`} height={14} />
          <Skeleton height={42} radius={10} />
        </View>
      ))}
    </View>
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
  lists,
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
  lists: ComponentProps<typeof EntrySheet>["lists"];
  /** The app's numbers didn't load (offline, or the server failed). */
  factsFailed: boolean;
  onRetry: () => void;
  onClose: () => void;
}) {
  // Once found, the drawer keeps the row it opened and looks no further: a move takes it out of this table's pages before
  // the server answers, and the form being saved, with what was typed in it, stays where it is (and stays to say why, if
  // it's refused).
  const [opened, setOpened] = useState<TableRow | null>(null);
  const { row: found, error, missing, retry } = useRecordRow(col.id, id, { lookup: !opened });
  if (found && found !== opened) setOpened(found);
  const row = found ?? opened;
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
  return (
    <EntrySheet
      slug={slug}
      col={col}
      data={data}
      row={row}
      today={today}
      facts={facts}
      lists={lists}
      onClose={onClose}
    />
  );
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

/** The app's lists (To-do's Work and Personal), when `col` is one of them; else null. */
function listCols(bundle: AppBundle, col: Collection): Collection[] | null {
  const keys = listsOf(bundle.app.config);
  if (!keys.includes(col.key)) return null;
  return keys.flatMap((key) => bundle.collections.filter((c) => c.key === key));
}

/** The date and time a table's Data shows as one When (`data.columns`' `when`), which its form asks for together. */
function whenOf(data: TableData): { date: string; time?: string; label: string } | null {
  for (const column of data.columns) if ("when" in column) return { ...column.when, label: column.label ?? "When" };
  return null;
}

/**
 * Add a spend, Edit spend, Add money in, Edit money in, New to-do: what `data.add` lists. A list's row also picks its
 * list (List chips, after its first field): the form becomes that list's, and saving moves the row there.
 */
function EntrySheet({
  slug,
  col,
  data: own,
  row,
  today,
  facts,
  lists,
  onClose,
}: {
  slug: string;
  col: Collection;
  data: TableData;
  row?: TableRow;
  today: Ymd;
  facts: CommandFacts | null;
  /** The app's lists, when `col` is one: its row may move between them. */
  lists: { cols: Collection[]; data: Record<string, TableData> } | null;
  onClose: () => void;
}) {
  const [listKey, setListKey] = useState(col.key);
  const target = lists?.cols.find((c) => c.key === listKey) ?? col;
  const data = lists?.data[listKey] ?? own;
  const add = data.add!;
  const when = whenOf(data);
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
  // Another list's form keeps what's typed, and starts what it adds as a new row there would (Work's Task).
  const pickList = (key: string) => {
    const next = lists?.data[key]?.add;
    const into = lists?.cols.find((c) => c.key === key);
    if (!next || !into) return;
    setListKey(key);
    setValues((v) => ({
      ...Object.fromEntries(next.fields.map((f) => [f.field, opening(fieldOf(into, f.field), f, undefined, today)])),
      ...v,
    }));
  };
  const floor = facts ? shownStart(facts.state, 0) : null;
  const signed = col.signedFieldKey;
  const negative = !!row && !!signed && typeof row.data[signed] === "number" && (row.data[signed] as number) < 0;

  const check = (): { field: string; text: string } | null => {
    for (const f of add.fields) {
      const field = fieldOf(target, f.field);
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
        // A to-do's day may be left out.
        if (when?.date === f.field) continue;
        if (!value) return { field: f.field, text: "Pick the day it came in." };
        if (f.max === "today" && value > today) return { field: f.field, text: "Pick today or an earlier day." };
        if (floor && value < floor) return { field: f.field, text: `Pick ${dayMonth(floor)} or later.` };
      } else if (field?.type === "text" && f.field !== when?.time && !value.trim()) {
        return { field: f.field, text: f.empty ?? "Say what it was." };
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
      const field = fieldOf(target, f.field);
      const value = values[f.field] ?? "";
      if (field?.type === "currency") body[f.field] = (negative && f.field === signed ? -1 : 1) * Number(value);
      else body[f.field] = field?.type === "text" ? value.trim() : value;
    }
    // A time with no day is today's. No day at all is the person's own choice ("No date"): sent as none, so the server
    // doesn't date it today as it does a to-do said with no day.
    if (when?.time && body[when.time] && !body[when.date]) body[when.date] = today;
    if (when?.date && !body[when.date]) body[when.date] = null;
    // A form with no date of its own files for today, by the server's clock.
    const dated = target.dateFieldKey && add.fields.some((f) => f.field === target.dateFieldKey);
    if (!row && target.dateFieldKey && !dated) body[target.dateFieldKey] = today;
    const dateValue = dated ? values[target.dateFieldKey!] : null;
    const earlier = dateValue && facts ? countsIn(facts, dateValue) : null;
    try {
      if (row) {
        const to = target.id === col.id ? undefined : target.id;
        await update.mutateAsync({ id: row.id, collectionId: col.id, data: body, to });
        tintRows([row.id]);
      } else {
        const made = await create.mutateAsync({ collectionId: target.id, data: body });
        tintRows([made.id]);
      }
      haptic.success();
      onClose();
      say(earlier ? `Saved. Counts in ${earlier}` : row && (lists || !dated) ? "Saved" : `Saved to ${target.label}`);
    } catch (e) {
      haptic.error();
      setProblem({ field: "", text: failureText(e) });
    }
  };

  const fieldView = (f: (typeof add.fields)[number]) => {
    const field = fieldOf(target, f.field);
    const label = f.label ?? field?.label ?? f.field;
    const value = values[f.field] ?? "";
    const bad = problem?.field === f.field;
    if (f.field === when?.time) return null;
    if (f.field === when?.date) {
      const time = when.time ?? "";
      return (
        <WhenField
          key={f.field}
          label={when.label}
          date={value || null}
          time={values[time] || null}
          around={today}
          onChange={(next) => {
            setProblem(null);
            setValues((v) => ({
              ...v,
              [f.field]: next.date ?? "",
              ...(when.time ? { [time]: next.time ?? "" } : null),
            }));
          }}
          testID="row-when"
        />
      );
    }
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
          maxLength={typeof f.max === "number" ? f.max : TEXT_MAX}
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
  };

  const [first, ...rest] = add.fields;
  // The hint, Save and Delete sit under the form, so the keyboard never hides Save, nor what Save says when it can't
  // (Drawer `foot`): the prototype's hint is right above Save, after When.
  const foot = (
    <>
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
    </>
  );
  return (
    <Drawer title={row ? add.editTitle : add.title} onClose={onClose} foot={foot} testID="row-drawer">
      {fieldView(first)}
      {lists ? (
        <ChipField
          label="List"
          options={lists.cols.map((c) => ({ value: c.key, label: c.label }))}
          value={listKey}
          onChange={pickList}
          testID="row-list"
        />
      ) : null}
      {rest.map(fieldView)}
      {row && !lists ? <ReadOnlyField label="Last edited" value={lastEdited(row)} testID="row-edited" /> : null}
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

// As the form's own body and fields (`setup/Drawer`): 14 between fields, 6 under a label.
const styles = StyleSheet.create({
  skeleton: { gap: 14 },
  skeletonField: { gap: 6 },
});
