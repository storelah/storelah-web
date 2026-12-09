// A row's preview made editable (board v127 `ipCard`, `ipTodo`, `ipEntry`; rounds 47, 48, 58, 81, 96 and 97), never a
// labelled form: the same layout as the preview, its top row the app's badge alone. The title (and a spend's amount
// after its currency) and the note are typed straight into their places, seamless (round 97: no wash, box or ring; the
// caret in the brand's ink); the one badge opens its choices: the due date the Due date panel under it (Drawer.tsx
// WhenPanel), a choice (Category) a small menu with a tick (ui/Menu.tsx PickMenu); money in's "Money in" changes
// nothing. What the badge no longer shows is changed under View info (round 97): "List:", "Priority:", a spend's "Day:"
// (its month popup), each on the badges' own pill. Then the row of the trash (leading, a red trash-2 on the grey
// button) and View info (trailing), just above the foot, where the preview's buttons now read Cancel and Done (round
// 81: HIG's Cancel leading, Done trailing). Done is off while a rule breaks, the rule's words under the badge once
// something is changed; Cancel goes back with nothing changed. As the item's page (round 96, a preview's Expand,
// `page`): a top bar with Back and the app's name in place of the badge, the details and the trash's row at its foot.
// The form itself (values, rules, save) is RowDrawer's useEntryForm.
import { useRef, useState, type ReactNode, type Ref } from "react";
import { Keyboard, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Svg, { Path } from "react-native-svg";

import { isYes } from "@storelah/shared/records/filters";
import { NOTE_MAX } from "@storelah/shared/templates/spec";
import type { TableField } from "@storelah/shared/templates/data-view";
import type { TableView, TableViewRow } from "@storelah/shared/templates/spec";

import { dayWord } from "@/features/home/today";
import { WhenPanel } from "@/features/setup/Drawer";
import { PageHead } from "@/features/shell/headers";
import { realTime, whenWords } from "@/features/setup/when";
import { useCurrency } from "@/lib/currency";
import type { TableRow } from "@/lib/api/queries/rows";
import type { Collection } from "@/renderer/views";
import { TickGlyph, TrashGlyph } from "@/renderer/tree/icons";
import { Button } from "@/ui/Button";
import { DatePopup } from "@/ui/DatePopup";
import { useFloatCard } from "@/ui/FloatCard";
import { PickMenu, type PickOption, type WindowRect } from "@/ui/Menu";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { NoteEditor, putKeyboardAway } from "@/ui/NoteEditor";
import {
  caretOf,
  FONTS,
  PREVIEW_BADGE,
  PREVIEW_CARD,
  TICK_FILL,
  useShelfInk,
  useTheme,
  useThemedStyles,
  type ThemeLook,
} from "@/ui/tokens";

import { lineLabel, type ViewLine } from "./preview";
import type { EntryForm } from "./RowDrawer";
import { MoreButton, MoreLine, MoreLines, PreviewBadge, PreviewFoot, PreviewTop } from "./RowPreview";

/**
 * The washed words and the badges (board v110 `.sv-ip .sv-w`; `.sv81.sv-ip .sv-badges .sv-bdg`, `.dd-row`, round 82
 * D): the soft grey, 8 corners, 2 by 6 in and pulled as far out, so the words stay where the preview has them; a badge
 * the preview's (24 high, round, Medium 12/16), 6 in on the right after a down triangle 8 by 5, 4 after its words.
 */
export const IN_PLACE = {
  wash: { radius: 8, padY: 2, padX: 6 },
  badge: { padRight: 6, gap: 4 },
  triangle: { width: 8, height: 5, opacity: 0.8 },
};

/** How long a menu waits for the keyboard to go before it measures its badge anyway. */
const KEYBOARD_GONE_MS = 400;

/** What a badge opens: the Due date panel under the badges, or a day's month popup (by its field). */
type Panel = { kind: "when" } | { kind: "day"; field: string } | null;

/** The badge's down triangle, turned up while what it opens is open. */
function Triangle({ color, up }: { color: string; up: boolean }) {
  const { width, height, opacity } = IN_PLACE.triangle;
  return (
    <Svg
      width={width}
      height={height}
      viewBox="0 0 8 5"
      style={[{ opacity }, up ? styles.up : null]}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    >
      <Path d="M0 0h8L4 5z" fill={color} />
    </Svg>
  );
}

/** One badge that opens something: its words, the triangle, its label for VoiceOver ("Priority, High priority"). */
function EditBadge({
  words,
  label,
  open,
  late = false,
  empty = false,
  onPress,
  badgeRef,
  testID,
}: {
  words: string;
  label: string;
  open: boolean;
  late?: boolean;
  empty?: boolean;
  onPress: () => void;
  badgeRef?: Ref<View>;
  testID: string;
}) {
  const theme = useTheme();
  const themed = useThemedStyles(makeThemed);
  // A late due date's words in `--c-over-ink`, as the preview's late badge.
  const lateInk = useShelfInk().lateInk;
  const color = late ? lateInk : empty ? theme.secondaryText : theme.ink.ink2;
  return (
    <Pressable
      ref={badgeRef}
      collapsable={false}
      onPress={onPress}
      hitSlop={{ top: 10, bottom: 10, left: 2, right: 2 }}
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${words}`}
      accessibilityState={{ expanded: open }}
      style={({ pressed }) => [styles.badge, themed.surface, pressed ? styles.pressed : null]}
      testID={testID}
    >
      <Text style={[styles.badgeWords, { color }]} numberOfLines={1} tabular>
        {words}
      </Text>
      <Triangle color={color} up={open} />
    </Pressable>
  );
}

/** A choice's badge and its menu: a list (List) or a select field (Priority, Category), words with the view's suffix. */
function PickBadge({
  label,
  options,
  value,
  onPick,
  testID,
}: {
  label: string;
  options: readonly PickOption[];
  value: string;
  onPick: (value: string) => void;
  testID: string;
}) {
  const ref = useRef<View>(null);
  const [anchor, setAnchor] = useState<WindowRect | null>(null);
  const [open, setOpen] = useState(false);
  const words = options.find(({ value: key }) => key === value)?.label ?? "None";
  const measure = () => ref.current?.measureInWindow((x, y, width, height) => setAnchor({ x, y, width, height }));
  return (
    <>
      <EditBadge
        badgeRef={ref}
        words={words}
        label={label}
        open={open}
        onPress={() => {
          setOpen(true);
          // With the keyboard up, the menu waits for it to go (or 400 ms), so it never opens behind it or where the
          // badge was (as SelectField's pull-down does).
          if (!Keyboard.isVisible()) return measure();
          let done = false;
          const once = () => {
            if (done) return;
            done = true;
            hidden.remove();
            clearTimeout(late);
            measure();
          };
          const hidden = Keyboard.addListener("keyboardDidHide", once);
          const late = setTimeout(once, KEYBOARD_GONE_MS);
          putKeyboardAway();
        }}
        testID={testID}
      />
      {open ? (
        <PickMenu
          anchor={anchor}
          label={label}
          options={options}
          chosen={[value]}
          onPick={onPick}
          onClose={() => {
            setOpen(false);
            setAnchor(null);
          }}
          testID={`${testID}-menu`}
        />
      ) : null}
    </>
  );
}

export function InPlaceEdit({
  form,
  app,
  templateSlug,
  view,
  col,
  row,
  today,
  lists,
  badgeLines,
  more,
  moreOpen,
  onMore,
  onCancel,
  onDelete,
  deleting,
  page = false,
}: {
  form: EntryForm;
  /** The app's name, on its badge (on the item's page, its top bar's title). */
  app: string;
  /** The template the app was made from: its badge's colour. */
  templateSlug: string | null | undefined;
  view: TableView;
  col: Collection;
  row: TableRow;
  today: string;
  lists: { cols: Collection[] } | null;
  /** The preview's badge lines: what a badge that can't be changed here says ("Money in"). */
  badgeLines: readonly ViewLine[];
  /** The preview's "View info" lines, and whether they show. */
  more: readonly ViewLine[];
  moreOpen: boolean;
  onMore: () => void;
  /** Cancel, and on the item's page Back. */
  onCancel: () => void;
  onDelete: () => void;
  deleting: boolean;
  /**
   * The item's page (round 96, a preview's Expand): laid out as a page, a top bar with Back and the app's name in place
   * of the badge, View info and the trash at the foot over Cancel and Done.
   */
  page?: boolean;
}) {
  const card = useFloatCard();
  const theme = useTheme();
  const themed = useThemedStyles(makeThemed);
  const lateInk = useShelfInk().lateInk;
  const currency = useCurrency();
  const { add, when, target, values, set, setValues, setProblem, problem, check, save, busy, negative, signed } = form;
  const { dayLimits } = form;
  const [panel, setPanel] = useState<Panel>(null);
  // The rule's words show once something has been changed (board svCheck on input); Done is off while one breaks. A row
  // that already broke one when it opened (a title past its length, a spend with no day or a later one) says why at
  // once, so Done is never off without a reason.
  const [touched, setTouched] = useState(false);
  const broken = check();
  const [brokeOnOpen] = useState(() => !!broken);
  const change = (key: string, value: string) => {
    setTouched(true);
    set(key, value);
  };
  const fieldOf = (key: string) => target.fields.find((f) => f.key === key) as TableField | undefined;
  const addOf = (key: string) => add.fields.find((f) => f.field === key);
  const done = view.tick ? isYes(row.data[view.tick]) : false;
  const fields = col.fields as TableField[];

  const title = addOf(view.title);
  const amount = view.amount ? addOf(view.amount) : undefined;
  const notes = (view.rows ?? []).flatMap((r) => ("field" in r && addOf(r.field)?.lines ? [addOf(r.field)!] : []));
  // Round 97 (board `.sv-ip .sv-w`): the title, note and amount are typed where they sit, in the preview's own type, with
  // no wash, box or ring; the caret and the selection in the brand's ink show where the typing goes.
  const caret = caretOf(theme);

  /**
   * What changes one line of the view here: the Due date badge, a list's or a choice's menu (List, Priority, Category),
   * a day's month popup; null for a line that can't be changed here (Added, Last edited, "Money in").
   */
  const editorOf = (spec: TableViewRow, i: number): ReactNode => {
    if ("when" in spec) {
      if (!when) return null;
      const date = values[when.date] || null;
      // Round 93: a time an older build saved that can't be on a clock ("06:86") is none, as When says.
      const time = realTime(when.time ? values[when.time] || null : null);
      const open = panel?.kind === "when";
      return (
        <EditBadge
          key={`when-${i}`}
          words={whenWords(date, time, today).replace(/^No date$/, spec.none ?? "No date")}
          label={when.label}
          open={open}
          late={!!date && date < today && !done}
          empty={!date && !time}
          onPress={() => {
            putKeyboardAway();
            setPanel(open ? null : { kind: "when" });
          }}
          testID="row-when"
        />
      );
    }
    if ("meta" in spec) {
      if (spec.meta !== "table" || !lists) return null;
      return (
        <PickBadge
          key={`list-${i}`}
          label={spec.label ?? "List"}
          options={lists.cols.map((c) => ({ value: c.key, label: c.label }))}
          value={form.listKey}
          onPick={(key) => {
            setTouched(true);
            form.pickList(key);
          }}
          testID="row-list"
        />
      );
    }
    const key = "logged" in spec ? spec.logged : spec.field;
    const field = fieldOf(key);
    if (!field || !(key in values)) return null;
    const label = ("label" in spec && spec.label) || field.label || key;
    if (field.type === "select") {
      const suffix = "suffix" in spec && spec.suffix ? spec.suffix : "";
      return (
        <PickBadge
          key={key}
          label={label}
          options={(field.options.choices ?? []).map(({ value: key, label: words }) => ({
            value: key,
            label: `${words}${suffix}`,
          }))}
          // A to-do from before priority reads as its view's `or`, Normal (round 51).
          value={values[key] || ("or" in spec && spec.or ? spec.or : "")}
          onPick={(next) => change(key, next)}
          testID={`row-${key}`}
        />
      );
    }
    if (field.type === "date") {
      const open = panel?.kind === "day" && panel.field === key;
      return (
        <EditBadge
          key={key}
          words={dayWord(values[key] || null, today) || "Pick a day"}
          label={label}
          open={open}
          empty={!values[key]}
          onPress={() => {
            putKeyboardAway();
            setPanel(open ? null : { kind: "day", field: key });
          }}
          testID={`row-${key}`}
        />
      );
    }
    return null;
  };

  // Round 97 (founder: "always have one badge present at all times only"): the one badge, changed here when it can be;
  // money in's "Money in" as the preview draws it.
  const badges = (view.badges ?? []).map((spec, i) => {
    const editor = editorOf(spec, i);
    if (editor) return editor;
    const line = badgeLines.find((l) => l.label === lineLabel(spec, fields));
    return line ? <PreviewBadge key={`badge-${i}`} line={line} /> : null;
  });
  // What the badge no longer shows is changed under View info (round 97, board `svInfo`): "List:", "Priority:", a
  // spend's "Day:", each with its badge; then the lines nothing changes ("Last edited: 5 min ago").
  const info = (view.more ?? []).map((spec, i) => {
    const label = lineLabel(spec, fields);
    const editor = editorOf(spec, i + (view.badges?.length ?? 0));
    if (editor)
      return (
        <View key={`info-${i}`} style={styles.infoRow} testID={`row-info-${label}`}>
          <Text style={[styles.infoLabel, themed.secondary]}>{`${label}:`}</Text>
          {editor}
        </View>
      );
    const line = more.find((l) => l.label === label);
    return line ? <MoreLine key={`info-${i}`} line={line} /> : null;
  });
  const hasInfo = info.some(Boolean);

  const words = problem?.text ?? ((touched || brokeOnOpen) && broken ? broken.text : "");
  const body = (
    <ScrollView
      style={[styles.scroll, page ? styles.pageScroll : null]}
      contentContainerStyle={[styles.body, page ? styles.pageBody : null]}
      bounces={false}
      keyboardShouldPersistTaps="handled"
      // A drag puts the keyboard away, as setup's screens do: neither the dimmed page nor a swipe closes this card.
      keyboardDismissMode="on-drag"
      onScroll={card ? (e) => card.scrollY.set(e.nativeEvent.contentOffset.y) : undefined}
      scrollEventThrottle={16}
      testID="row-edit-scroll"
    >
      <View style={styles.head}>
        {view.tick ? (
          <View
            style={[styles.tick, themed.tickRing, done ? styles.tickDone : null]}
            accessible={false}
            importantForAccessibility="no-hide-descendants"
          >
            {done ? <TickGlyph color={PREVIEW_CARD.tickInk} /> : null}
          </View>
        ) : null}
        {title ? (
          // The words keep the preview's place (`.sv-w` is inline): the box takes the line, the field only what it holds.
          <View style={styles.hug}>
            <TextInput
              value={values[title.field] ?? ""}
              onChangeText={(next) => change(title.field, next.replace(/\s*\n\s*/g, " "))}
              // Never shorter than what it holds (a sentence said), so nothing is cut; Done says it's too long.
              maxLength={Math.max(typeof title.max === "number" ? title.max : 32, (values[title.field] ?? "").length)}
              placeholder={title.placeholder}
              placeholderTextColor={theme.placeholder}
              accessibilityLabel={title.label ?? fieldOf(title.field)?.label ?? "What"}
              multiline
              submitBehavior="blurAndSubmit"
              returnKeyType="done"
              {...caret}
              style={[styles.inPlace, styles.title, themed.ink, styles.fits, done ? themed.secondary : null]}
              testID={`row-${title.field}`}
            />
          </View>
        ) : null}
        {amount ? (
          // Board v127 `ipEntry`: one amount, as the preview writes it ("RM 6.70"): the prefix with its space kept as a
          // no-break space (the board's `&nbsp;`, which iOS never drops at a line's end), then the field, fitted to
          // its digits, right up against it (`.ev-amt` gap 0).
          <View style={styles.amountWrap} testID="row-amount-wrap">
            <Text
              style={[styles.title, themed.ink]}
              tabular
            >{`${negative && amount.field === signed ? "−" : ""}${currency.prefix.replace(/ $/, "\u00a0")}`}</Text>
            <TextInput
              value={values[amount.field] ?? ""}
              onChangeText={(next) => change(amount.field, next.replace(amount.int ? /[^0-9]/g : /[^0-9.]/g, ""))}
              keyboardType={amount.int ? "number-pad" : "decimal-pad"}
              placeholder={amount.int ? "0" : "0.00"}
              placeholderTextColor={theme.placeholder}
              accessibilityLabel="Amount"
              {...caret}
              style={[styles.inPlace, styles.title, themed.ink, styles.amount]}
              testID={`row-${amount.field}`}
            />
          </View>
        ) : null}
      </View>
      {/* Round 97: the note is rich text (ui/NoteEditor.tsx), seamless as the title, in the preview's own Regular. */}
      {notes.map((f) => (
        <NoteEditor
          key={f.field}
          value={values[f.field] ?? ""}
          onChange={(next) => change(f.field, next)}
          max={typeof f.max === "number" ? f.max : NOTE_MAX}
          placeholder="Add a note"
          accessibilityLabel={f.label ?? fieldOf(f.field)?.label ?? "Note"}
          style={{ ...IN_PLACE_INPUT, ...NOTE_TYPE, color: theme.ink.ink2 }}
          containerStyle={styles.hugNote}
          testID={`row-${f.field}`}
        />
      ))}
      <View style={styles.badges} testID="row-edit-badges">
        {badges}
      </View>
      {panel?.kind === "when" && when ? (
        <WhenPanel
          date={values[when.date] || (when.time && realTime(values[when.time] || null) ? today : null)}
          time={when.time ? values[when.time] || null : null}
          around={today}
          onChange={(next) => {
            setTouched(true);
            setProblem(null);
            setValues((v) => ({
              ...v,
              [when.date]: next.date ?? "",
              ...(when.time ? { [when.time]: next.time ?? "" } : null),
            }));
          }}
          onClose={() => setPanel(null)}
          inPlace
          testID="row-when"
        />
      ) : null}
      {panel?.kind === "day" ? (
        <DatePopup
          value={values[panel.field] || null}
          today={today}
          {...dayLimits(panel.field)}
          onPick={(day) => {
            change(panel.field, day);
            setPanel(null);
          }}
          onClose={() => setPanel(null)}
          testID={`row-${panel.field}-calendar`}
        />
      ) : null}
      {words ? (
        <Text style={[styles.hint, { color: lateInk }]} accessibilityLiveRegion="polite" testID="row-hint">
          {words}
        </Text>
      ) : null}
      {/* Round 97 (board `.sv-extra`, `.sv-acts`): the details open above the row of the trash and View info; on the
          item's page both sit at its foot (`.sv-page .sv-extra { margin-top: auto }`). */}
      {hasInfo && moreOpen ? (
        <MoreLines style={page ? styles.atFoot : null} testID="row-edit">
          {info}
        </MoreLines>
      ) : null}
      <View style={[styles.acts, page && !(hasInfo && moreOpen) ? styles.atFoot : null]} testID="row-edit-acts">
        <PressableScale
          onPress={onDelete}
          disabled={deleting}
          accessibilityRole="button"
          accessibilityLabel="Delete"
          accessibilityState={{ disabled: deleting }}
          style={[styles.delete, themed.surface, deleting ? styles.pressed : null]}
          testID="row-delete"
        >
          <TrashGlyph size={PREVIEW_CARD.close.glyph} color={lateInk} />
        </PressableScale>
        {hasInfo ? <MoreButton open={moreOpen} onPress={onMore} testID="row-edit" /> : null}
      </View>
    </ScrollView>
  );
  return (
    <View style={[styles.sheet, page ? styles.pageSheet : null]} testID="row-edit">
      {page ? (
        <PageHead title={app} onBack={onCancel} testID="row-page-head" />
      ) : (
        <PreviewTop app={app} templateSlug={templateSlug} heading={`${add.editTitle}, ${app}`} testID="row-edit" />
      )}
      {card ? <GestureDetector gesture={card.scroll}>{body}</GestureDetector> : body}
      <PreviewFoot>
        <Button
          label="Cancel"
          variant="soft"
          onPress={onCancel}
          style={PREVIEW_CARD.footButton}
          testID="row-drawer-close"
        />
        <Button
          label="Done"
          variant="brand"
          strong
          disabled={!!broken}
          loading={busy}
          onPress={() => void save()}
          style={PREVIEW_CARD.footButton}
          testID="row-save"
        />
      </PreviewFoot>
    </View>
  );
}

/** The fields a row's preview holds that its add form doesn't: the day a spend landed (`logged`, under View info). */
export function loggedKeys(view: TableView | undefined, addFields: readonly { field: string }[]): string[] {
  return [...(view?.badges ?? []), ...(view?.more ?? [])].flatMap((b) =>
    "logged" in b && !addFields.some((f) => f.field === b.logged) ? [b.logged] : [],
  );
}

/** `.sv-ip .sv-w` (round 97: no wash): pulled 2 by 6 out and padded back, so the words stay where the preview has them. */
const IN_PLACE_INPUT = {
  marginVertical: -IN_PLACE.wash.padY,
  marginHorizontal: -IN_PLACE.wash.padX,
  paddingHorizontal: IN_PLACE.wash.padX,
  paddingVertical: IN_PLACE.wash.padY,
};
/** The note (`.sv-ip .sv-note .sv-w`, round 97): the preview's own Regular 16/22 in ink-2. */
const NOTE_TYPE = { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 };

const styles = StyleSheet.create({
  // As the preview's sheet and scroll (RowPreview.tsx): 16 in at the sides, the title 10 under the top row, the foot's
  // 10 inside the scroll.
  sheet: { flexShrink: 1, minHeight: 0, paddingHorizontal: 16 },
  // The item's page (`.sv-page`): the whole height, the fields at the pages' 16 side margin.
  pageSheet: { flex: 1 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { gap: 14, paddingTop: PREVIEW_CARD.underTop, paddingBottom: PREVIEW_CARD.overFoot.inScroll },
  // `.sv-page`: the scroll fills the page, the title 20 under the top bar (its 6 and the page's 14), and the details
  // and the trash's row sink to its foot.
  pageBody: { flexGrow: 1, paddingTop: 20 },
  pageScroll: { flexGrow: 1 },
  atFoot: { marginTop: "auto" },
  head: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  // A tap just beside the words still lands in the field.
  inPlace: IN_PLACE_INPUT,
  title: {
    flexShrink: 1,
    fontFamily: FONTS.semibold,
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.3,
  },
  hug: { flex: 1, minWidth: 0, alignItems: "flex-start" },
  // The note takes the line (`.sv-rt` is a block): its bullets and the format bar under it need the width.
  hugNote: { marginTop: -4 },
  // Never past the line, pulled 6 out each side: as wide as its words.
  fits: { maxWidth: "100%", minWidth: 48 },
  amountWrap: { flexShrink: 0, flexDirection: "row", alignItems: "center" },
  // `.sv-ip .ev-amt .sv-amt`: as wide as its digits (or its placeholder) and 14 more, 12 of it the in-place padding and
  // 2 spare before the digits, which sit on the right; tabular, as the preview's.
  amount: {
    flexShrink: 0,
    textAlign: "right",
    paddingLeft: IN_PLACE.wash.padX + 2,
    fontVariant: ["tabular-nums"],
  },
  tick: {
    width: 24,
    height: 24,
    marginTop: 2,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  tickDone: { backgroundColor: TICK_FILL, borderColor: TICK_FILL },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  badge: {
    ...PREVIEW_BADGE.pill,
    flexDirection: "row",
    alignItems: "center",
    gap: IN_PLACE.badge.gap,
    paddingRight: IN_PLACE.badge.padRight,
  },
  badgeWords: PREVIEW_BADGE.words,
  up: { transform: [{ rotate: "180deg" }] },
  pressed: { opacity: 0.7 },
  hint: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20 },
  // `.sv81 .sv-extra .sv-irow`: "List:" and its badge, 6 apart, on their middles, at least 24 high, 15/20 in ink-3.
  infoRow: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 24 },
  infoLabel: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20 },
  // `.sv81 .sv-acts`: the trash leading, View info trailing, on their middles, 44 high, pulled 6 in at top and bottom.
  acts: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, marginVertical: -6 },
  // `.sv81 .sv-del` (round 97: "i prefer icon, simpler easier"): the preview's grey button (`.x-btn`, Close's 32 with
  // 10 corners on the soft grey, 44 to the finger), Lucide trash-2 at Close's 16 in the destructive red.
  delete: {
    width: PREVIEW_CARD.close.size,
    height: PREVIEW_CARD.close.size,
    borderRadius: PREVIEW_CARD.close.radius,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
});

/** The colours that follow the scheme (B4's recipe, ui/tokens.ts useThemedStyles). */
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    surface: { backgroundColor: t.ink.surface },
    ink: { color: t.ink.ink },
    ink2: { color: t.ink.ink2 },
    secondary: { color: t.secondaryText },
    tickRing: { borderColor: t.tickRing },
  });
