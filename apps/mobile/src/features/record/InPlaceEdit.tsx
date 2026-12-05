// A row's preview made editable in its own card (board v110 `ipCard`, `ipTodo`, `ipEntry`; rounds 47, 48, 58 and 81),
// never a labelled form: the same layout as the preview, its top row the app's badge alone. The title (and a spend's
// amount after its currency) and the note are typed straight into their places, each washed in the soft grey; the
// badges open their choices: the due date the Due date panel under them (Drawer.tsx WhenPanel), a list or a choice
// (List, Priority, Category) a small menu with a tick (ui/Menu.tsx PickMenu), a spend's day the month popup. Then "View
// info" and a red Delete, just above the foot, where the preview's two buttons now read Cancel and Done (round 81:
// HIG's Cancel leading, Done trailing, so the button tapped becomes Done where it was). Done is off while a rule breaks, the
// rule's words under the badges once something is changed; Cancel goes back to the preview with nothing changed. The
// form itself (values, rules, save) is RowDrawer's useEntryForm.
import { useRef, useState, type Ref } from "react";
import { Keyboard, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Svg, { Path } from "react-native-svg";

import { isYes } from "@storelah/shared/records/filters";
import type { TableField } from "@storelah/shared/templates/data-view";
import type { TableView } from "@storelah/shared/templates/spec";

import { dayWord } from "@/features/home/today";
import { WhenPanel } from "@/features/setup/Drawer";
import { realTime, whenWords } from "@/features/setup/when";
import { useCurrency } from "@/lib/currency";
import type { TableRow } from "@/lib/api/queries/rows";
import type { Collection } from "@/renderer/views";
import { TickGlyph } from "@/renderer/tree/icons";
import { Button } from "@/ui/Button";
import { DatePopup } from "@/ui/DatePopup";
import { useFloatCard } from "@/ui/FloatCard";
import { PickMenu, type PickOption, type WindowRect } from "@/ui/Menu";
import { Text } from "@/ui/Text";
import {
  FONTS,
  PREVIEW_BADGE,
  PREVIEW_CARD,
  TICK_FILL,
  useShelfInk,
  useTheme,
  useThemedStyles,
  type ThemeLook,
} from "@/ui/tokens";

import type { ViewLine } from "./preview";
import type { EntryForm } from "./RowDrawer";
import { MoreButton, MoreLines, PreviewFoot, PreviewTop } from "./RowPreview";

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
          Keyboard.dismiss();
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
  more,
  moreOpen,
  onMore,
  onCancel,
  onDelete,
  deleting,
}: {
  form: EntryForm;
  /** The app's name, on its badge. */
  app: string;
  /** The template the app was made from: its badge's colour. */
  templateSlug: string | null | undefined;
  view: TableView;
  col: Collection;
  row: TableRow;
  today: string;
  lists: { cols: Collection[] } | null;
  /** The preview's "View info" lines, and whether they show. */
  more: readonly ViewLine[];
  moreOpen: boolean;
  onMore: () => void;
  onCancel: () => void;
  onDelete: () => void;
  deleting: boolean;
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

  const title = addOf(view.title);
  const amount = view.amount ? addOf(view.amount) : undefined;
  const notes = (view.rows ?? []).flatMap((r) => ("field" in r && addOf(r.field)?.lines ? [addOf(r.field)!] : []));

  const badges = (view.badges ?? []).map((spec, i) => {
    if ("when" in spec) {
      if (!when) return null;
      const date = values[when.date] || null;
      // Round 93: a time an older build saved that can't be on a clock ("06:86") is none, as When says.
      const time = realTime(when.time ? values[when.time] || null : null);
      const open = panel?.kind === "when";
      return (
        <EditBadge
          key={`when-${i}`}
          words={whenWords(date, time, today)}
          label={when.label}
          open={open}
          late={!!date && date < today && !done}
          empty={!date && !time}
          onPress={() => {
            Keyboard.dismiss();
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
          value={values[key] ?? ""}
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
            Keyboard.dismiss();
            setPanel(open ? null : { kind: "day", field: key });
          }}
          testID={`row-${key}`}
        />
      );
    }
    return null;
  });

  const words = problem?.text ?? ((touched || brokeOnOpen) && broken ? broken.text : "");
  const body = (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.body}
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
          // The wash hugs the words (`.sv-w` is inline): the box takes the line, the field only what it holds.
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
              style={[
                styles.wash,
                themed.surface,
                styles.title,
                themed.ink,
                styles.fits,
                done ? themed.secondary : null,
              ]}
              testID={`row-${title.field}`}
            />
          </View>
        ) : null}
        {amount ? (
          <View style={styles.amountWrap}>
            <Text
              style={[styles.title, themed.ink]}
              tabular
            >{`${negative && amount.field === signed ? "−" : ""}${currency.prefix}`}</Text>
            <TextInput
              value={values[amount.field] ?? ""}
              onChangeText={(next) => change(amount.field, next.replace(amount.int ? /[^0-9]/g : /[^0-9.]/g, ""))}
              keyboardType={amount.int ? "number-pad" : "decimal-pad"}
              placeholder={amount.int ? "0" : "0.00"}
              placeholderTextColor={theme.placeholder}
              accessibilityLabel="Amount"
              style={[styles.wash, themed.surface, styles.title, themed.ink, styles.amount]}
              testID={`row-${amount.field}`}
            />
          </View>
        ) : null}
      </View>
      {notes.map((f) => (
        <View key={f.field} style={styles.hugNote}>
          <TextInput
            value={values[f.field] ?? ""}
            onChangeText={(next) => change(f.field, next)}
            multiline
            maxLength={typeof f.max === "number" ? f.max : 400}
            placeholder="Add a note"
            placeholderTextColor={theme.placeholder}
            accessibilityLabel={f.label ?? fieldOf(f.field)?.label ?? "Note"}
            style={[styles.wash, themed.surface, styles.note, themed.ink2, styles.fits]}
            testID={`row-${f.field}`}
          />
        </View>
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
      {more.length ? (
        <>
          <MoreButton open={moreOpen} onPress={onMore} testID="row-edit" />
          {moreOpen ? <MoreLines lines={more} testID="row-edit" /> : null}
        </>
      ) : null}
      <Pressable
        onPress={onDelete}
        disabled={deleting}
        accessibilityRole="button"
        accessibilityLabel="Delete"
        style={({ pressed }) => [styles.delete, pressed || deleting ? styles.pressed : null]}
        testID="row-delete"
      >
        <Text style={[styles.deleteWords, { color: lateInk }]}>Delete</Text>
      </Pressable>
    </ScrollView>
  );
  return (
    <View style={styles.sheet} testID="row-edit">
      <PreviewTop app={app} templateSlug={templateSlug} heading={`${add.editTitle}, ${app}`} testID="row-edit" />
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

/** The fields a row's preview badges hold that its add form doesn't: the day a spend landed (`logged`). */
export function loggedKeys(view: TableView | undefined, addFields: readonly { field: string }[]): string[] {
  return (view?.badges ?? []).flatMap((b) =>
    "logged" in b && !addFields.some((f) => f.field === b.logged) ? [b.logged] : [],
  );
}

const styles = StyleSheet.create({
  // As the preview's sheet and scroll (RowPreview.tsx): 16 in at the sides, the title 10 under the top row, the foot's
  // 10 inside the scroll.
  sheet: { flexShrink: 1, minHeight: 0, paddingHorizontal: 16 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { gap: 14, paddingTop: PREVIEW_CARD.underTop, paddingBottom: PREVIEW_CARD.overFoot.inScroll },
  head: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  // `.sv-ip .sv-w`: the soft grey behind the words, pulled 2 by 6 out so they stay where the preview has them (the
  // board's inline wash adds nothing to the line's height).
  wash: {
    marginVertical: -IN_PLACE.wash.padY,
    marginHorizontal: -IN_PLACE.wash.padX,
    paddingHorizontal: IN_PLACE.wash.padX,
    paddingVertical: IN_PLACE.wash.padY,
    borderRadius: IN_PLACE.wash.radius,
    borderCurve: "continuous",
  },
  title: {
    flexShrink: 1,
    fontFamily: FONTS.semibold,
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.3,
  },
  hug: { flex: 1, minWidth: 0, alignItems: "flex-start" },
  hugNote: { marginTop: -4, alignItems: "flex-start" },
  // Never past the line, pulled 6 out each side: as wide as its words.
  fits: { maxWidth: "100%", minWidth: 48 },
  amountWrap: { flexShrink: 0, flexDirection: "row", alignItems: "center", gap: 6 },
  amount: { minWidth: 56, textAlign: "right", flexShrink: 0 },
  // The note (`.sv-ip .sv-note .sv-w`): SemiBold 16/22 in ink-2, as the board's editor draws it.
  note: { fontFamily: FONTS.semibold, fontSize: 16, lineHeight: 22 },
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
  // `.sv81 .btn-del`: red words in the middle, 44 high, Medium 16/22; 8 from what is above it and from the foot.
  delete: {
    alignSelf: "center",
    height: 44,
    marginTop: -6,
    marginBottom: -10,
    paddingHorizontal: 12,
    justifyContent: "center",
  },
  deleteWords: { fontFamily: FONTS.medium, fontSize: 16, lineHeight: 22 },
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
