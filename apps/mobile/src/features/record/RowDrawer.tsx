// A row of a template's table, in its drawer (README "Drawers", `poc.html` SHEETS): the add and edit forms, fields from
// `data.add`; a row the app added, read only with "It was a different amount"; and a locked table's row, read only with
// "Change in Settings" and "Delete". A card opens an entry by its id, and Home's "Add a spend" the add form, by the table's key
// (EntryDrawer). Other apps keep RecordSheet.
//
// A typed row of a table with a `data.view` opens as its preview first (`poc.html` v70 viewSheet, RowPreview), the same
// in every template. The preview floats (round 46b): a card grown out of the row that was tapped (DrawerShell `card`,
// ui/FloatCard.tsx). Its Expand (rounds 93 and 96, ./expand.ts) opens the row's page over the screen it was on, its
// form laid out as a page (DrawerShell `page`, InPlaceEdit `page`): full width and height, Back and the app's name on
// top, Cancel and Done at the foot. Back, Cancel, Done and the trash each close it onto exactly where it was opened (the
// screen under it is never touched). Data's row opened with `edit` turns the card into its form in place (board v110,
// rounds 47, 48, 58 and 81), and Cancel comes back to the preview. The dimmed background closes the preview, never the
// form being edited. A to-do's tick on the preview ticks it. A row the app added and a locked row stay
// drawers. Round 93 (one behaviour for one job): every change made here ends in the undo ring, as a voice change does:
// a tick on the preview says "Done", a hand edit saved from the form "Changed", each with Undo.
import { useRouter } from "expo-router";
import { useMemo, useState, type ComponentProps } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";

import { shownStart } from "@storelah/shared/money/calendar";
import type { CommandFacts, LockedTable } from "@storelah/shared/money/commands";
import { countsIn, lockedRowSheet, rowGot } from "@storelah/shared/money/draft";
import { rm as rmSen } from "@storelah/shared/money/values";
import { dayMonth, type Ymd } from "@storelah/shared/money/ymd";
import { APP_TZ, zonedInstant } from "@storelah/shared/clock";
import { relativeTime } from "@storelah/shared/format";
import { isYes } from "@storelah/shared/records/filters";
import { donePatch, flagItem, flagRule, undonePatch } from "@storelah/shared/records/mark-done";
import { listsOf, shownValue, tableDataOf, type TableField } from "@storelah/shared/templates/data-view";
import {
  NOTE_MAX,
  type TableData,
  type TableView,
  type TemplateEngine,
  type TemplateSetup,
} from "@storelah/shared/templates/spec";

import { ChangeByVoiceLayer, useRecordingChange } from "@/features/capture/ChangeByVoice";
import { usePreviewAside } from "@/features/capture/UpgradeSheet";
import { CHANGED, markChange, previewRoll, useChangeMark } from "@/features/capture/change-wash";
import { FlowToast, useFlowToast } from "@/features/numbers/FlowToast";
import { TourSpot } from "@/features/onboarding/spots";
import { TourOver, useGuideOnPreview } from "@/features/onboarding/Guide";
import {
  AmountField,
  DateField,
  DeleteWord,
  Drawer,
  DrawerShell,
  Field,
  FilledInput,
  NoteField,
  ReadOnlyField,
  SelectField,
  WhenField,
} from "@/features/setup/Drawer";
import { Cta, Hint } from "@/features/setup/parts";
import { useUndo } from "@/features/shell/UndoRing";
import { failureText } from "@/lib/api/client";
import type { AppBundle } from "@/lib/api/queries/apps";
import { useMoneyFacts, useNumbers } from "@/lib/api/queries/money";
import { CurrencyContext, currencyOfApp, useCurrency } from "@/lib/currency";
import { useAddRecord, useDeleteRecords, useRestoreRecords, useUpdateRecord } from "@/lib/api/queries/records";
import { useRecordRow, type TableRow } from "@/lib/api/queries/rows";
import { useSession } from "@/lib/auth/session";
import { LINKS } from "@/lib/links";
import { useNow } from "@/lib/now";
import type { Collection } from "@/renderer/views";
import { openRows } from "@/store/row-in";
import { Banner } from "@/ui/Banner";
import { haptic } from "@/ui/haptics";
import { EASE_OUT, KEEP_UNDER_REDUCE_MOTION } from "@/ui/motion";
import { ShimmerBar, useShimmer } from "@/ui/SkeletonCard";
import { useUpNextInk } from "@/ui/tokens";

import { InPlaceEdit, loggedKeys } from "./InPlaceEdit";
import { rowView, type ViewLine } from "./preview";
import { PreviewSkeleton, RowPreview } from "./RowPreview";

/**
 * The add form, with `preset` values set (a To-do day sheet's date), or a row by its id; `edit`, a preview's Expand from
 * elsewhere: the row's form open at once (round 93).
 */
export type DrawerTarget =
  { kind: "add"; preset?: Readonly<Record<string, string>> } | { kind: "row"; id: string; edit?: boolean };

type Frozen = { engine?: TemplateEngine; setup?: TemplateSetup };

/** Which of the engine's locked tables this is, or null for an open one. */
function lockedTableOf(col: Collection, engine: TemplateEngine | undefined): LockedTable | null {
  if (col.writePolicy !== "locked") return null;
  return engine?.tables.plan === col.key ? "plan" : "commitments";
}

const fieldOf = (col: Collection, key: string) => col.fields.find((f) => f.key === key) as TableField | undefined;
/** The most letters a text field takes, unless its form says otherwise. */
const TEXT_MAX = 32;
/** The most letters this form's text field takes. */
const textMax = (f: { max?: unknown }) => (typeof f.max === "number" ? f.max : TEXT_MAX);
/** When a row last changed, said relative to `now` (R44 §3): "5 min ago", "Yesterday, 8:17 pm". */
const lastEdited = (row: TableRow, now: number) => (row.updatedAt ? relativeTime(row.updatedAt, now) : "");

/** Now (ms): the server's day at the clock's time, as Recently added says "10 min ago". */
function useNowAt(today: Ymd): number {
  const clock = useNow().slice(11, 16);
  return Date.parse(zonedInstant(APP_TZ, `${today}T${clock}`) ?? "");
}

/** Takes a typed row out, with the undo ring to put it back. */
export function useRemoveRow(col: Collection) {
  const remove = useDeleteRecords(col.id);
  const restore = useRestoreRecords(col.id);
  const say = useFlowToast((s) => s.say);
  const offerUndo = useUndo((s) => s.offerUndo);
  return {
    pending: remove.isPending,
    remove: async (id: string) => {
      try {
        const { batchId } = await remove.mutateAsync([id]);
        haptic.success();
        offerUndo("Deleted", () => {
          restore.mutateAsync(batchId).catch((e: unknown) => say(failureText(e)));
        });
      } catch (e) {
        haptic.error();
        say(failureText(e));
      }
    },
  };
}

/** Hears each write of a to-do's done from its preview, the tick and a refusal putting it back (a set keeps its rows). */
export type OnDone = (id: string, done: boolean) => void;

/** A row moved to another of the app's lists by its edit form: the list, and what was saved. */
type Moved = { to: Collection; data: Record<string, unknown> };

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
  onDone,
  onAdded,
  onSettings,
}: {
  bundle: AppBundle;
  col: Collection;
  target: DrawerTarget;
  canEdit: boolean;
  onClose: () => void;
  onDone?: OnDone;
  /** The add form saved a row, to the table of this key. */
  onAdded?: (table: string) => void;
  /** A locked row's "Change in Settings", on the app page: its Settings, from this table. Else the app opens there. */
  onSettings?: () => void;
}) {
  const config = bundle.app.config as Frozen | null | undefined;
  const tables = tableDataOf(bundle.app.config);
  const data = tables[col.key];
  const slug = bundle.app.slug;
  const money = useMoneyFacts(slug, { enabled: !!config?.engine });
  const facts = money.data ?? null;
  // Its amounts in the app's currency (round 64), wherever it's opened from.
  const currency = currencyOfApp(facts?.state, bundle.collections);
  if (!data) return null;
  const cols = listCols(bundle, col);
  const lists = cols ? { cols, data: tables } : null;
  if (target.kind === "add") {
    return (
      <CurrencyContext.Provider value={currency}>
        <EntrySheet
          slug={slug}
          col={col}
          data={data}
          today={bundle.today}
          facts={facts}
          lists={lists}
          preset={target.preset}
          onClose={onClose}
          onAdded={onAdded}
        />
      </CurrencyContext.Provider>
    );
  }
  return (
    <CurrencyContext.Provider value={currency}>
      <RowSheet
        key={target.id}
        slug={slug}
        app={bundle.app.name}
        templateSlug={bundle.app.templateSlug}
        col={col}
        tables={tables}
        id={target.id}
        edit={!!target.edit}
        today={bundle.today}
        facts={facts}
        canEdit={canEdit}
        config={config}
        lists={lists}
        factsFailed={money.isError}
        onRetry={() => void money.refetch()}
        onClose={onClose}
        onDone={onDone}
        onSettings={onSettings}
      />
    </CurrencyContext.Provider>
  );
}

/**
 * A table's drawer, by its app's bundle and the table's key, opened from outside the app page: an entry a card opened by
 * its id (`openRow`: a calendar day's spent rows), or the add form (Home's "Add a spend"). Its opener has the bundle in
 * hand, so it opens once, as the form it is.
 */
export function EntryDrawer({
  bundle,
  table,
  target,
  onClose,
  onDone,
}: {
  bundle: AppBundle;
  /** Its table's key. */
  table: string;
  target: DrawerTarget;
  onClose: () => void;
  onDone?: OnDone;
}) {
  const { state } = useSession();
  const col = bundle.collections.find((c) => c.key === table);
  if (!col) return null;
  return (
    <RowDrawer
      bundle={bundle}
      col={col}
      target={target}
      canEdit={state === "ready"}
      onClose={onClose}
      onDone={onDone}
    />
  );
}

/** What a sheet says when what it opens did not load: why, and Try Again (a row's, a commitment's preview). */
export function NotLoaded({ onRetry }: { onRetry: () => void }) {
  return (
    <Banner
      tone="bad"
      title="This did not load"
      message="Check your connection, then try again."
      action={{ label: "Try Again", onPress: onRetry }}
    />
  );
}

/**
 * A to-do's tick on its preview, written as the app's other ticks are (flagRule, donePatch, intent "tick"), so it shows
 * at once wherever the to-do is drawn; `onDone` hears it, and a refusal putting it back. Ticked, the undo ring offers to
 * take "Done" back, as a list's tick does (round 93, board `tdv-undo`); a tick refused withdraws it.
 */
function useToggleDone(col: Collection, field: string | undefined, onDone?: OnDone) {
  const { mutateAsync } = useUpdateRecord();
  const say = useFlowToast((s) => s.say);
  const offerUndo = useUndo((s) => s.offerUndo);
  const withdraw = useUndo((s) => s.withdraw);
  return (row: TableRow) => {
    const rule = field ? flagRule({ doneField: field }) : null;
    if (!rule || !field) return;
    const write = (done: boolean) => {
      const data = done ? donePatch(rule) : undonePatch(rule);
      onDone?.(row.id, done);
      return mutateAsync({ id: row.id, collectionId: col.id, data, item: flagItem(rule, data), intent: "tick" }).catch(
        (e: unknown) => {
          onDone?.(row.id, !done);
          haptic.error();
          say(failureText(e));
          throw e;
        },
      );
    };
    const done = !isYes(row.data[field]);
    haptic.selection();
    if (!done) {
      write(false).catch(() => {});
      return;
    }
    const undo = () => void write(false).catch(() => {});
    write(true).catch(() => withdraw(undo));
    offerUndo("Done", undo);
  };
}

/** A form's shape while its row is on its way: its fields as soft bars. */
function FormSkeleton() {
  const sweep = useShimmer();
  const ink = useUpNextInk();
  return (
    <View
      style={styles.waiting}
      accessible
      accessibilityLabel="Loading this row"
      accessibilityState={{ busy: true }}
      testID="row-drawer-loading"
    >
      {[0, 1, 2].map((k) => (
        <View key={k} style={styles.waitingField}>
          <ShimmerBar width={84} height={16} radius={6} sweep={sweep} ink={ink} />
          <ShimmerBar height={42} radius={10} sweep={sweep} ink={ink} />
        </View>
      ))}
    </View>
  );
}

function RowSheet({
  slug,
  app,
  templateSlug,
  col: first,
  tables,
  id,
  edit: editAtOnce,
  today,
  facts,
  canEdit,
  config,
  lists,
  factsFailed,
  onRetry,
  onClose,
  onDone,
  onSettings,
}: {
  slug: string;
  /** The app's name, on a preview's badge over its title. */
  app: string;
  /** The template the app was made from: the badge's colour. */
  templateSlug: string | null | undefined;
  col: Collection;
  tables: Record<string, TableData>;
  id: string;
  /** Its form open at once: a preview's Expand from elsewhere opened it here (./expand.ts). */
  edit: boolean;
  today: Ymd;
  facts: CommandFacts | null;
  canEdit: boolean;
  config: Frozen | null | undefined;
  lists: ComponentProps<typeof EntrySheet>["lists"];
  /** The app's numbers didn't load (offline, or the server failed). */
  factsFailed: boolean;
  onRetry: () => void;
  onClose: () => void;
  onDone?: OnDone;
  onSettings?: () => void;
}) {
  // The table the row is in: a to-do moved to the other list from its edit form takes its preview with it.
  const [col, setCol] = useState(first);
  const data = tables[col.key] ?? tables[first.key];
  // Once found, the drawer keeps the row it opened and looks no further: a move takes it out of this table's pages before
  // the server answers, and the form being saved, with what was typed in it, stays where it is (and stays to say why, if
  // it's refused).
  const [opened, setOpened] = useState<TableRow | null>(null);
  const { row: found, error, missing, retry } = useRecordRow(col.id, id, { lookup: !opened });
  if (found && found !== opened) setOpened(found);
  const row = found ?? opened;
  const [different, setDifferent] = useState(false);
  // The preview swaps in its form in place, and remembers "View info" while the sheet is open.
  const [editing, setEditing] = useState(editAtOnce && canEdit);
  // Once the card has turned into its form, coming back to the preview fades it in too.
  const [turned, setTurned] = useState(false);
  const edit = (on: boolean) => {
    setTurned(true);
    setEditing(on);
  };
  const [more, setMore] = useState(false);
  // Its page (round 96): Expand's, over the screen the preview was opened on.
  const [page, setPage] = useState(false);
  // What a change of this entry just moved (spoken, or by hand), rolled once on its preview (round 94).
  const changeMark = useChangeMark(id);
  // A spoken change of something View info holds (a to-do's priority, round 97) opens it, so the change shows; once
  // for each change.
  const [shownFor, setShownFor] = useState<number | null>(null);
  // Its change being recorded: the veil stands in for the dim, and the voice is drawn over the card (ChangeByVoice.tsx).
  const changing = useRecordingChange(id);
  // The first open's guide on its preview steps: its own scrim stands in for the dim (board `onb-card`).
  const guided = useGuideOnPreview(id);
  // Stepped aside for the upgrade sheet (its "Edit by voice" at the week's limit): no two Modals at once.
  const aside = usePreviewAside(id);
  const locked = lockedTableOf(col, config?.engine);
  const view = locked ? undefined : data.view;
  const tick = useToggleDone(col, view?.tick, onDone);
  const now = useNowAt(today);
  // Until the row is found it says why it can't open yet: a card opens an entry its table's pages may not hold yet. A
  // locked row also waits for the app's numbers.
  if (!row || (locked && !facts)) {
    const failed = !!error || (locked && factsFailed);
    const why = failed ? (
      <NotLoaded onRetry={error ? retry : onRetry} />
    ) : missing ? (
      <Hint text="This row is not here any more." center testID="row-drawer-missing" />
    ) : null;
    // A preview's table waits in the preview's shape, in the sheet the preview will fill.
    if (view && !why)
      return (
        <DrawerShell onClose={onClose} card testID="row-sheet">
          <PreviewSkeleton app={app} templateSlug={templateSlug} onClose={onClose} testID="row-drawer-loading" />
        </DrawerShell>
      );
    if (view)
      return (
        <DrawerShell onClose={onClose} testID="row-sheet">
          <Drawer title={col.label} onClose={onClose} testID="row-drawer">
            {why}
          </Drawer>
        </DrawerShell>
      );
    return (
      <Drawer title={col.label} onClose={onClose} testID="row-drawer">
        {why ?? <FormSkeleton />}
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
        onClose={onClose}
        onSettings={onSettings}
      />
    );
  }
  // A row the app added stays read only, with "It was a different amount"; so does any row of a read-only session,
  // unless its table previews it (with no Edit).
  if (row.source === "app" || (!canEdit && !view)) {
    if (different && facts) return <DifferentAmount slug={slug} id={id} facts={facts} onClose={onClose} />;
    return (
      <ReadOnlyRow
        col={col}
        data={data}
        row={row}
        now={now}
        onDifferent={row.source === "app" && canEdit ? () => setDifferent(true) : undefined}
        onClose={onClose}
      />
    );
  }
  if (!view)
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
  // Back from the form: to the preview. A to-do moved to the other list is shown there as saved, with nothing more to
  // read: that list's pages hold it once they're read again.
  const back = (moved?: Moved) => {
    if (moved) {
      setCol(moved.to);
      setOpened({ ...row, data: { ...row.data, ...moved.data } });
    }
    edit(false);
  };
  const model = rowView(view, row, { fields: col.fields as TableField[], app, table: col.label, today, now });
  const roll = changeMark
    ? previewRoll(changeMark, model, (before) =>
        rowView(
          view,
          { ...row, data: { ...row.data, ...before } },
          { fields: col.fields as TableField[], app, table: col.label, today, now },
        ),
      )
    : undefined;
  if (roll && roll.at !== shownFor && [...roll.from.keys()].some((slot) => slot.startsWith("more:"))) {
    setShownFor(roll.at);
    setMore(true);
  }
  // The preview floats, a card grown out of the row that was tapped; Edit turns that card into its form in place, fading
  // in (board v93, rounds 47, 48 and 58: no drawer), and while it's edited neither the dimmed page nor a swipe closes it.
  // Expand opens it as its page instead, which closes onto where the preview was opened.
  if (aside) return null;
  if (page)
    return (
      <DrawerShell onClose={onClose} page held over={<FlowToast over ring={{}} />} testID="row-sheet">
        <InPlaceSheet
          slug={slug}
          col={col}
          data={data}
          row={row}
          today={today}
          facts={facts}
          lists={lists}
          app={app}
          templateSlug={templateSlug}
          view={view}
          badgeLines={model.badges}
          more={model.more}
          moreOpen={more}
          onMore={() => setMore(!more)}
          onClose={onClose}
          onBack={() => onClose()}
          page
        />
      </DrawerShell>
    );
  return (
    <DrawerShell
      onClose={onClose}
      card
      held={editing}
      veiled={changing || guided}
      over={
        <>
          {/* The first open's guide over the preview (features/onboarding/Tour.tsx), under the voice's own layer. */}
          <TourOver recordId={row.id} />
          <ChangeByVoiceLayer recordId={row.id} />
          {/* What a save says, once: over the dock above the card's dim, the page's own toast stepping aside. */}
          <FlowToast over ring={{}} />
        </>
      }
      testID="row-sheet"
    >
      {editing ? (
        <Animated.View key="edit" entering={IN_PLACE} style={styles.inPlace} testID="row-sheet-edit">
          <InPlaceSheet
            slug={slug}
            col={col}
            data={data}
            row={row}
            today={today}
            facts={facts}
            lists={lists}
            app={app}
            templateSlug={templateSlug}
            view={view}
            badgeLines={model.badges}
            more={model.more}
            moreOpen={more}
            onMore={() => setMore(!more)}
            onClose={onClose}
            onBack={back}
          />
        </Animated.View>
      ) : (
        <Animated.View key="view" entering={turned ? IN_PLACE : undefined} style={styles.inPlace}>
          <TourSpot name="preview-card" style={styles.inPlace}>
            <RowPreview
              model={model}
              app={app}
              templateSlug={templateSlug}
              more={more}
              onMore={() => setMore(!more)}
              onClose={onClose}
              expand={canEdit ? { label: `Open in ${app}`, onPress: () => setPage(true) } : undefined}
              onTick={canEdit && view.tick ? () => tick(row) : undefined}
              voice={canEdit && col.key !== config?.engine?.tables.moneyIn ? row.id : undefined}
              roll={roll}
            />
          </TourSpot>
        </Animated.View>
      )}
    </DrawerShell>
  );
}

/**
 * The preview's card edited in place, or its page (board v127 `ipCard`; ./InPlaceEdit.tsx): the row's form held by
 * useEntryForm, with the day its preview's View info shows (a spend's) editable too, and the trash.
 */
function InPlaceSheet({
  app,
  templateSlug,
  view,
  badgeLines,
  more,
  moreOpen,
  onMore,
  page = false,
  ...props
}: EntryFormProps & {
  row: TableRow;
  app: string;
  templateSlug: string | null | undefined;
  view: TableView;
  badgeLines: readonly ViewLine[];
  more: readonly ViewLine[];
  moreOpen: boolean;
  onMore: () => void;
  onBack: (moved?: Moved) => void;
  page?: boolean;
}) {
  const extra = useMemo(() => loggedKeys(view, props.data.add?.fields ?? []), [view, props.data.add]);
  const form = useEntryForm({ ...props, extra });
  const { remove, pending } = useRemoveRow(props.col);
  return (
    <InPlaceEdit
      form={form}
      app={app}
      templateSlug={templateSlug}
      view={view}
      col={props.col}
      row={props.row}
      today={props.today}
      lists={props.lists}
      badgeLines={badgeLines}
      more={more}
      moreOpen={moreOpen}
      onMore={onMore}
      page={page}
      onCancel={() => props.onBack()}
      onDelete={() => {
        props.onClose();
        void remove(props.row.id);
      }}
      deleting={pending}
    />
  );
}

/**
 * The value a form opens on: the row's, its absolute value for an amount, or, for a new row, the field's default. An
 * existing row's empty value stays empty unless its column says how an empty one reads (`emptyReads`): a to-do from
 * before priority shows Normal, so its form opens on Normal (`poc.html` tdSheet, round 51); a spend with no category
 * opens with none, never on the form's Food.
 */
function opening(
  field: TableField | undefined,
  add: NonNullable<TableData["add"]>["fields"][number],
  row: TableRow | undefined,
  today: Ymd,
  reads?: string,
): string {
  const value = row?.data[add.field];
  if (field?.type === "currency") {
    if (typeof value !== "number") return "";
    const n = Math.abs(value);
    return add.int && Number.isInteger(n) ? String(n) : n.toFixed(2);
  }
  if (value != null && value !== "") return String(value);
  if (row) return reads ?? "";
  return add.default === "today" ? today : add.default == null ? "" : String(add.default);
}

/** How Data shows `field` when a row has no value (its column's `or`: To-do's Priority reads Normal); else none. */
function emptyReads(data: TableData, field: string): string | undefined {
  for (const column of data.columns) if ("field" in column && column.field === field) return column.or;
  return undefined;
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

const NO_EXTRA: readonly string[] = [];

type EntryFormProps = {
  slug: string;
  col: Collection;
  data: TableData;
  row?: TableRow;
  today: Ymd;
  facts: CommandFacts | null;
  /** The app's lists, when `col` is one: its row may move between them. */
  lists: { cols: Collection[]; data: Record<string, TableData> } | null;
  /** A new row's values set before it opens, over what the form starts with (a To-do day sheet's date). */
  preset?: Readonly<Record<string, string>>;
  onClose: () => void;
  /** Opened from the row's preview: its ✕ and Save go back to it, with where a move took the row and what it holds. */
  onBack?: (moved?: Moved) => void;
  /** A new row was saved, to the table of this key. */
  onAdded?: (table: string) => void;
  /**
   * Fields edited beyond `data.add`'s, by key: the day a spend or money in landed, which its preview's badge changes in
   * place (board v103 `ipDay`). Each is a day: needed, today or earlier, and not before the first pay month's start.
   */
  extra?: readonly string[];
};

/**
 * One row's form, whichever way it's drawn (the drawer, EntrySheet, or the preview's card edited in place,
 * ./InPlaceEdit.tsx): what `data.add` lists and what each holds, the list a to-do is moving to, the rules Save checks
 * (`check`, null when none breaks) and the save itself.
 */
export function useEntryForm({
  slug,
  col,
  data: own,
  row,
  today,
  facts,
  lists,
  preset,
  onClose,
  onBack,
  onAdded,
  extra = NO_EXTRA,
}: EntryFormProps) {
  const currency = useCurrency();
  const [listKey, setListKey] = useState(col.key);
  const target = lists?.cols.find((c) => c.key === listKey) ?? col;
  const data = lists?.data[listKey] ?? own;
  const add = data.add!;
  const when = whenOf(data);
  const say = useFlowToast((s) => s.say);
  const offerUndo = useUndo((s) => s.offerUndo);
  const create = useAddRecord();
  const update = useUpdateRecord();
  const now = useNowAt(today);
  const [values, setValues] = useState<Record<string, string>>(() => ({
    ...Object.fromEntries(
      add.fields.map((f) => [
        f.field,
        preset?.[f.field] ?? opening(fieldOf(col, f.field), f, row, today, emptyReads(data, f.field)),
      ]),
    ),
    ...Object.fromEntries(
      extra.map((key) => [key, typeof row?.data[key] === "string" ? String(row.data[key]).slice(0, 10) : ""]),
    ),
  }));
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
  // A date field's days as `check` holds them, for its month popup to grey the rest (round 93, the board's min and max):
  // none before the first pay month's start, and none after today for a day that landed (a spend's, money in's).
  const dayLimits = (key: string): { min?: Ymd; max?: Ymd } => ({
    min: floor ?? undefined,
    max: extra.includes(key) || add.fields.some((f) => f.field === key && f.max === "today") ? today : undefined,
  });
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
            text: f.int
              ? `Enter an amount in ${currency.unit}.`
              : `Enter an amount up to ${currency.prefix}${most.toLocaleString("en")}.`,
          };
      } else if (field?.type === "date") {
        // A to-do's day may be left out.
        if (when?.date === f.field) continue;
        if (!value) return { field: f.field, text: "Pick the day it came in." };
        if (f.max === "today" && value > today) return { field: f.field, text: "Pick today or an earlier day." };
        if (floor && value < floor) return { field: f.field, text: `Pick ${dayMonth(floor)} or later.` };
      } else if (field?.type === "text" && f.field !== when?.time && !f.lines && !value.trim()) {
        return { field: f.field, text: f.empty ?? "Say what it was." };
      } else if (field?.type === "text" && !f.lines && value.trim().length > textMax(f)) {
        // Words filled in from what was said ("Where should this go?") may run past the field: said here, never cut.
        return { field: f.field, text: `Keep it to ${textMax(f)} characters.` };
      }
    }
    for (const key of extra) {
      const value = values[key] ?? "";
      if (!value) return { field: key, text: "Pick the day it came in." };
      if (value > today) return { field: key, text: "Pick today or an earlier day." };
      if (floor && value < floor) return { field: key, text: `Pick ${dayMonth(floor)} or later.` };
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
      // An empty note on a row that had none stays out: there's nothing to save or clear.
      if (f.lines && !value.trim() && !row?.data[f.field]) continue;
      if (field?.type === "currency") body[f.field] = (negative && f.field === signed ? -1 : 1) * Number(value);
      else body[f.field] = field?.type === "text" ? value.trim() : value;
    }
    // A day changed in place goes with it; one left as it was stays out.
    for (const key of extra)
      if (values[key] && values[key] !== String(row?.data[key] ?? "").slice(0, 10)) body[key] = values[key];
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
        // Round 93: a hand edit is undone as a voice change is: "Changed" with Undo, sending what it held back (the
        // whole row to the list it came from, when it moved).
        const before = to
          ? { ...row.data }
          : Object.fromEntries(Object.keys(body).map((k) => [k, row.data[k] ?? null]));
        // Round 94: the preview it goes back to rolls what changed (`poc.html` r94Seen), as a voice change's does.
        markChange(row.id, before);
        offerUndo(CHANGED, () => {
          update
            .mutateAsync({ id: row.id, collectionId: target.id, data: before, ...(to ? { to: col.id } : null) })
            .catch((e: unknown) => {
              haptic.error();
              say(failureText(e));
            });
        });
      } else {
        const made = await create.mutateAsync({ collectionId: target.id, data: body });
        // Round 94: where it shows first (Data's table), it opens into place; no colour.
        openRows([made.id]);
      }
      haptic.success();
      if (onBack) onBack(row && target.id !== col.id ? { to: target, data: body } : undefined);
      else onClose();
      if (!row) onAdded?.(target.key);
      // An edit's ring speaks for it; only where it now counts is still said.
      if (earlier) say(`Saved. Counts in ${earlier}`);
      else if (!row) say(`Saved to ${target.label}`);
    } catch (e) {
      haptic.error();
      setProblem({ field: "", text: failureText(e) });
    }
  };

  const busy = create.isPending || update.isPending;
  return {
    add,
    when,
    target,
    listKey,
    pickList,
    values,
    set,
    setValues,
    problem,
    setProblem,
    check,
    dayLimits,
    save,
    busy,
    negative,
    signed,
    now,
  };
}

/** A row's form, as `useEntryForm` holds it. */
export type EntryForm = ReturnType<typeof useEntryForm>;

/**
 * Add a spend, Edit spend, Additional income, Edit additional income, New to-do: what `data.add` lists, each under its
 * label, a choice of a few as one row with its pull-down (Category, Type). A list's row also picks its list (List,
 * after its first field and the note that follows it, round 45): the form becomes that list's, and saving moves the row
 * there.
 */
function EntrySheet(props: EntryFormProps) {
  const { col, row, today, lists, onClose, onBack } = props;
  const form = useEntryForm(props);
  const { add, when, target, listKey, pickList, values, set, setValues, problem, setProblem, save, busy } = form;
  const { negative, signed, now, dayLimits } = form;
  const { remove, pending } = useRemoveRow(col);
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
        <SelectField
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
          {...dayLimits(f.field)}
          onChange={(next) => set(f.field, next ?? "")}
          bad={bad}
          testID={`row-${f.field}`}
        />
      );
    }
    // A note: a few lines, growing as it's typed in, and never needed to save (R44 §4).
    if (f.lines)
      return (
        <Field key={f.field} label={label}>
          <NoteField
            value={value}
            onChangeText={(next) => set(f.field, next)}
            lines={f.lines}
            maxLength={typeof f.max === "number" ? f.max : NOTE_MAX}
            placeholder={f.placeholder}
            accessibilityLabel={label}
            testID={`row-${f.field}`}
          />
        </Field>
      );
    return (
      <Field key={f.field} label={label}>
        <FilledInput
          value={value}
          onChangeText={(next) => set(f.field, next)}
          // Never shorter than what it was filled with (B3: a sentence said), so nothing is cut; Save says it's too long.
          maxLength={Math.max(textMax(f), value.length)}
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

  // What it is, then its note right after it (round 45: "Notes comes right after the title"), then the rest.
  const lead = 1 + add.fields.slice(1).findIndex((f) => !f.lines);
  const first = lead > 0 ? add.fields.slice(0, lead) : add.fields;
  const rest = lead > 0 ? add.fields.slice(lead) : [];
  // The hint, Save and Delete sit under the form, so the keyboard never hides Save, nor what Save says when it can't
  // (Drawer `foot`): the prototype's hint is right above Save, after When.
  const foot = (
    <>
      <Hint text={problem?.text ?? ""} bad testID="row-hint" />
      <Cta label="Save" paper loading={busy} onPress={() => void save()} testID="row-save" />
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
    <Drawer
      title={row ? add.editTitle : add.title}
      onClose={onBack ? () => onBack() : onClose}
      closeLabel={onBack ? "Back" : undefined}
      foot={foot}
      testID="row-drawer"
    >
      {first.map(fieldView)}
      {lists ? (
        <SelectField
          label="List"
          options={lists.cols.map((c) => ({ value: c.key, label: c.label }))}
          value={listKey}
          onChange={pickList}
          testID="row-list"
        />
      ) : null}
      {rest.map(fieldView)}
      {row && !lists ? <ReadOnlyField label="Last edited" value={lastEdited(row, now)} testID="row-edited" /> : null}
    </Drawer>
  );
}

/** A row the app added: it can only be read, and added to. A read-only session reads any row here. */
function ReadOnlyRow({
  col,
  data,
  row,
  now,
  onDifferent,
  onClose,
}: {
  col: Collection;
  data: TableData;
  row: TableRow;
  now: number;
  onDifferent?: () => void;
  onClose: () => void;
}) {
  const rows = (data.add?.fields ?? [])
    .map((f) => {
      const field = fieldOf(col, f.field);
      const label = f.label ?? field?.label ?? f.field;
      return [label, field ? shownValue(field, row.data[f.field]) : "", !!f.lines] as const;
    })
    .filter(([, value, note]) => !note || value !== "");
  const showsWho = data.columns.some((c) => "meta" in c);
  return (
    <Drawer title={col.label} onClose={onClose} testID="row-drawer">
      {rows.map(([label, value]) => (
        <ReadOnlyField key={label} label={label} value={value} />
      ))}
      {showsWho ? <ReadOnlyField label="Added by" value={row.source === "app" ? "The app" : "You"} /> : null}
      <ReadOnlyField label="Last edited" value={lastEdited(row, now)} testID="row-edited" />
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

/**
 * A locked table's row: read only, with "Change in Settings" (`poc.html` SHEETS.locked: Settings is where the numbers
 * change) and "Delete", and what deleting it does.
 */
function LockedSheet({
  slug,
  table,
  id,
  facts,
  canEdit,
  onClose,
  onSettings,
}: {
  slug: string;
  table: LockedTable;
  id: string;
  facts: CommandFacts;
  canEdit: boolean;
  onClose: () => void;
  onSettings?: () => void;
}) {
  const router = useRouter();
  const numbers = useNumbers(slug);
  const say = useFlowToast((s) => s.say);
  const offerUndo = useUndo((s) => s.offerUndo);
  const [error, setError] = useState("");
  const sheet = lockedRowSheet(facts, table, id);
  if (!sheet) return null;

  const toSettings = () => {
    onClose();
    if (onSettings) onSettings();
    else router.push(LINKS.app(slug, "structure"));
  };
  const remove = () => {
    numbers.mutate(
      { kind: "deleteRow", table, id },
      {
        onSuccess: () => {
          haptic.success();
          onClose();
          offerUndo("Deleted", () => {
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
          <Cta label="Change in Settings" paper onPress={toSettings} testID="row-settings" />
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

/** The card turning into its form, or back (board `.sv-card` edit in place): a quick fade, kept under Reduce Motion. */
const IN_PLACE = FadeIn.duration(200).easing(EASE_OUT).reduceMotion(KEEP_UNDER_REDUCE_MOTION);

const styles = StyleSheet.create({
  // The preview or its form fills the card, which scrolls what's taller than it.
  inPlace: { flexShrink: 1, minHeight: 0 },
  // A form's fields as they'll stand: a label over a filled field, 14 apart.
  waiting: { gap: 14 },
  waitingField: { gap: 6 },
});
