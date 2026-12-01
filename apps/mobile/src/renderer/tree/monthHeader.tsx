// `monthHeader`: the month on the left, ‹ › together on the right, and under the month its pill: the field that moves
// this month's start (`poc.html` `.msw`, `.cal-start`). With no pill, the month's dates are a tap detail on its name.
//
// `size: "page"` is the pay month above a page of cards (`poc.html` pmHead): its eyebrow, the month set large with ⓘ
// beside it, ‹ › of 32 pt, and its dates under it as plain words with a ⌄. To-do's week sets its month the same, with
// "This week" or its dates under it (`sub`, v70 tdWeekLabel), and away from this week a small Today button beside
// them that brings it back (`today`, `.wk-today`).
//
// With a `key`, the month sits over a dot and a word for each list, its ‹ › of 32 pt beside both (`poc.html` v58
// tdMonthHead, `.tkey`).
//
// `size: "day"` is To-do's month and `size: "cycle"`, from v69, Expenses' calendar over a pay month (`poc.html`
// tdMonthHead, calHeadInner, `.tcal .tmh`): the date picked (`pick`) large in the app's ink, with its month and year
// under it; with none picked, today's on the page that holds it, else the name of the month the page ends in, with its
// year under it. Its ‹ › of 32 pt sit level with the large line. The key is the grid's to draw. A build on catalogue 4
// named a `day` page by the month it starts in, so Expenses' calendar is `cycle`, which that build draws as its name.
//
// `size: "title"` (revision 8, `poc.html` v88 calHeadInner, tdMonthHead, `.wk-head`): one row, `text` (500 14/20) on the
// middle of ‹ › (32 pt, 8 apart, round 10 on the grey, 20 pt chevrons at 1.25), with the year of the page's end when it
// isn't today's (`year`) and the week's Today beside it away from this week. With `views`, a switch under it, full width
// ("Heatmap | Activity", `.cv-seg`), setting its text state. A build that doesn't know `title` draws the plain row.
// Revision 10: with a `title` (board round 78, calHeadInner), the card's title and its ⓘ lead the row in `text`'s place;
// `text` is read with the ⓘ ("About this pay month, 25 Oct – 24 Nov") and said when the page changes. With `home`
// (round 53, tdWeekHead), a round back-to-today icon sits left of ‹ › whenever today isn't the day in view, in place of
// the Today chip; it brings this week back with today picked and no set shown.
import { useContext, useEffect, useRef, type ReactNode } from "react";
import { AccessibilityInfo, Pressable, StyleSheet, View } from "react-native";

import { plainText, type BindScope } from "@storelah/shared/blocks/bind";
import { dayMonth, monthName, yearOf } from "@storelah/shared/money/ymd";
import { withYear } from "@storelah/shared/render/calendar";

import { Segmented } from "@/renderer/blocks/Segmented";
import { Text } from "@/ui/Text";
import { FONTS, useTheme, useThemedStyles, type ThemeLook } from "@/ui/tokens";

import { useBound, useStateValue, useTree, type BlockProps } from "./bind";
import { OnCardContext } from "./card";
import { BackGlyph, BackToTodayGlyph, ChevronDownGlyph, ChevronRightGlyph, InfoGlyph } from "./icons";
import { useCardText, useDayLook, useToneColor } from "./look";
import { PageShownContext, PagerStepContext, type PagerStep } from "./pager";
import { useTip } from "./Tip";
import { pickedDay, weekday } from "./todo";

type Pill = { text: string; tap: unknown };
type Key = { label: string; tone: string }[];
type Action = { do?: string; state?: string };

function Arrow({
  label,
  on,
  onPress,
  testID,
  page,
  onCard,
  glyph,
}: {
  label: string;
  on: boolean;
  onPress: () => void;
  testID: string;
  page: boolean;
  onCard: boolean;
  glyph: (color: string) => ReactNode;
}) {
  const themed = useThemedStyles(makeThemed);
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !on }}
      disabled={!on}
      onPress={onPress}
      style={[
        [styles.arrow, themed.arrow],
        page ? [styles.pageArrow, themed.pageArrow] : null,
        page && onCard ? themed.cardArrow : null,
        on ? null : styles.arrowOff,
      ]}
      testID={testID}
    >
      {glyph(on ? t.ink.ink : t.ink.ink3)}
    </Pressable>
  );
}

/** What ‹ › step through, as VoiceOver says it: "Earlier pay month", "Later week". */
const UNITS = { payMonth: "pay month", month: "month", week: "week" } as const;

/** What the card's pages step by, as its arrows name it. */
function useUnit(): string {
  const { config } = useTree();
  return UNITS[(config.pages as { by?: keyof typeof UNITS } | undefined)?.by ?? "month"] ?? UNITS.month;
}

function Arrows({ id, pager, page }: { id: string; pager: PagerStep; page: boolean }) {
  // White on a card's grey (`poc.html` `.wk-sw`), grey on the page (`.pm`).
  const onCard = useContext(OnCardContext);
  const unit = useUnit();
  return (
    <View style={[styles.arrows, page ? styles.pageArrows : null]}>
      <Arrow
        label={`Earlier ${unit}`}
        on={pager.canBack}
        onPress={() => pager.step(-1)}
        testID={`${id}-back`}
        page={page}
        onCard={onCard}
        glyph={(color) => <BackGlyph color={color} />}
      />
      <Arrow
        label={`Later ${unit}`}
        on={pager.canNext}
        onPress={() => pager.step(1)}
        testID={`${id}-next`}
        page={page}
        onCard={onCard}
        glyph={(color) => <ChevronRightGlyph color={color} />}
      />
    </View>
  );
}

/** The pay month above a page of cards. */
function PageHeader({ node, scope, title, range }: BlockProps & { scope: BindScope; title: string; range: string }) {
  const themed = useThemedStyles(makeThemed);
  const t = useTheme();
  const { run, slug } = useTree();
  const pager = useContext(PagerStepContext);
  // A template's preview has no app behind it, and nothing there explains itself on tap.
  const info = slug ? (node.info as Action[] | undefined) : undefined;
  const [open] = useStateValue(info?.find((a) => a.do === "toggle")?.state);
  const pill = node.pill as Pill | undefined;
  return (
    <View style={styles.page}>
      {node.eyebrow ? (
        <Text style={[styles.eyebrow, themed.eyebrow]}>{plainText(String(node.eyebrow), scope)}</Text>
      ) : null}
      <View style={styles.pageRow}>
        <View style={styles.pageTitle}>
          <Text
            style={[styles.pageName, themed.pageName]}
            numberOfLines={1}
            accessibilityRole="header"
            testID={`${node.id}-month`}
          >
            {title}
          </Text>
          {info ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${title}'s summary`}
              accessibilityState={{ expanded: !!open }}
              onPress={() => run(info, scope)}
              style={styles.info}
              testID={`${node.id}-info`}
            >
              <InfoGlyph color={t.ink.ink3} />
            </Pressable>
          ) : null}
        </View>
        {node.arrows && pager ? <Arrows id={node.id} pager={pager} page /> : null}
      </View>
      {node.sub ? (
        <View style={styles.subRow}>
          <Text style={[styles.sub, themed.sub]} testID={`${node.id}-sub`}>
            {plainText(String(node.sub), scope)}
          </Text>
          {typeof node.today === "string" && pager && !pager.atHome ? (
            <TodayButton label={node.today} onPress={pager.home} testID={`${node.id}-today`} />
          ) : null}
        </View>
      ) : null}
      {pill ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${range.replace(" – ", " to ")}, change the start`}
          onPress={() => run(pill.tap, scope)}
          style={styles.dates}
          testID={`${node.id}-pill`}
        >
          <Text style={[styles.datesWords, themed.datesWords]} tabular>
            {plainText(pill.text, scope)}
          </Text>
          <ChevronDownGlyph color={t.ink.ink3} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Back to the page that holds today: a soft chip of the app's colour (`poc.html` v70 `.wk-today`). */
function TodayButton({ label, onPress, testID }: { label: string; onPress: () => void; testID: string }) {
  const day = useDayLook();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={10}
      onPress={onPress}
      style={({ pressed }) => [styles.today, { backgroundColor: day.chip }, pressed ? styles.todayDown : null]}
      testID={testID}
    >
      <Text style={[styles.todayWords, { color: day.todayInk }]}>{label}</Text>
    </Pressable>
  );
}

export function MonthHeaderBlock({ node }: BlockProps) {
  const themed = useThemedStyles(makeThemed);
  const t = useTheme();
  const cardText = useCardText();
  const scope = useBound(node);
  const { run } = useTree();
  const pager = useContext(PagerStepContext);
  const showTip = useTip();
  const name = useRef<View>(null);
  const title = plainText(String(node.text ?? ""), scope);
  const pill = node.pill as Pill | undefined;
  const { from, to } = (scope.page ?? {}) as { from?: string; to?: string };
  const range = from && to ? `${dayMonth(from)} – ${dayMonth(to)}` : "";
  if (node.size === "title") return <TitleHeader node={node} scope={scope} title={title} />;
  if (node.size === "page") return <PageHeader node={node} scope={scope} title={title} range={range} />;
  if (node.size === "day" || node.size === "cycle") return <DayHeader node={node} scope={scope} />;
  if (Array.isArray(node.key)) return <KeyHeader node={node} title={title} />;
  return (
    <View style={styles.row}>
      <View style={styles.month}>
        {pill ? (
          <>
            <Text style={[styles.name, themed.name]} testID={`${node.id}-month`}>
              {title}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${range.replace(" – ", " to ")}, change the start`}
              onPress={() => run(pill.tap, scope)}
              style={[styles.pill, themed.pill]}
              testID={`${node.id}-pill`}
            >
              <Text style={[styles.pillWords, themed.pillWords]} tabular>
                {plainText(pill.text, scope)}
              </Text>
              <ChevronDownGlyph color={t.brandInk} />
            </Pressable>
          </>
        ) : (
          <Pressable
            ref={name}
            collapsable={false}
            onPress={() => range && showTip(range, name.current)}
            testID={`${node.id}-month`}
          >
            <Text style={[styles.name, themed.name, range ? cardText.dotted : null]}>{title}</Text>
          </Pressable>
        )}
      </View>
      {node.arrows && pager ? <Arrows id={node.id} pager={pager} page={false} /> : null}
    </View>
  );
}

/** The date picked large, over its month and year; ‹ › level with it. */
function DayHeader({ node, scope }: BlockProps & { scope: BindScope }) {
  const themed = useThemedStyles(makeThemed);
  const { config, today } = useTree();
  const pager = useContext(PagerStepContext);
  const day = useDayLook();
  const [stored] = useStateValue(typeof node.pick === "string" ? node.pick : undefined);
  const { from, to } = (scope.page ?? {}) as { from?: string; to?: string };
  if (!from || !to) return null;
  const date = pickedDay(stored, String(node.pick), scope, config, today);
  // A pay month goes by the month it ends in, as its name does.
  const big = date ? String(Number(date.slice(8, 10))) : monthName(to);
  const under = date ? `${monthName(date)} ${yearOf(date)}` : String(yearOf(to));
  return (
    <View style={styles.dayRow}>
      <View
        style={styles.dayTitle}
        accessible
        accessibilityRole="header"
        accessibilityLabel={`${big} ${under}`}
        testID={`${node.id}-month`}
      >
        <Text style={[styles.dayBig, { color: day.todayInk }]} numberOfLines={1} tabular testID={`${node.id}-big`}>
          {big}
        </Text>
        <Text style={[styles.dayUnder, themed.dayUnder]} numberOfLines={1}>
          {under}
        </Text>
      </View>
      {node.arrows && pager ? (
        <View style={styles.dayArrows}>
          <Arrows id={node.id} pager={pager} page />
        </View>
      ) : null}
    </View>
  );
}

type Views = { state: string; options: { key: string; label: string }[] };

/** One of the title row's ‹ ›: 32 pt, round 10, on the grey; with nowhere to go, no fill and its chevron faint. */
function TitleArrow({
  label,
  on,
  onPress,
  testID,
  back,
}: {
  label: string;
  on: boolean;
  onPress: () => void;
  testID: string;
  back: boolean;
}) {
  const themed = useThemedStyles(makeThemed);
  const t = useTheme();
  const color = on ? t.ink.ink : t.ink.ink3;
  // On a card's grey the board's grey would vanish: white there, as `.wk-sw` on a card.
  const onCard = useContext(OnCardContext);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !on }}
      disabled={!on}
      onPress={onPress}
      style={({ pressed }) => [
        [styles.titleArrow, themed.titleArrow],
        onCard ? themed.cardArrow : null,
        on ? null : styles.titleArrowOff,
        pressed ? themed.titleArrowDown : null,
      ]}
      testID={testID}
    >
      {back ? <BackGlyph color={color} stroke={1.25} /> : <ChevronRightGlyph color={color} stroke={1.25} />}
    </Pressable>
  );
}

type Home = { pick: string; set?: string };

/** "Sunday 15 Nov". */
const longDay = (date: string) => `${weekday(date)} ${dayMonth(date)}`;

/**
 * Back to today (board round 53, `.wk-back`): a turning arrow, so it isn't read as the earlier-week arrow beside it. It
 * picks today on this week and closes any set shown. Round 80 (the founder, 1 Dec: "why is the back button yellow colour
 * to refer to today's date?? Think about it man, horrible"): the same neutral grey button as the ‹ › beside it (32 pt,
 * round 10, `--surface`, white on a card's grey, `--surface-2` pressed) with its arrow in ink. No accent colour.
 */
function BackToToday({ home, pager, testID }: { home: Home; pager: PagerStep; testID: string }) {
  const { today } = useTree();
  const themed = useThemedStyles(makeThemed);
  const theme = useTheme();
  const onCard = useContext(OnCardContext);
  const [pick, setPick] = useStateValue(home.pick);
  const [set, setSet] = useStateValue(home.set);
  const away = !pager.atHome || (typeof pick === "string" && pick !== today) || (typeof set === "string" && !!set);
  if (!away) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Back to today, ${longDay(today)}`}
      hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
      onPress={() => {
        if (home.set) setSet(null);
        setPick(null);
        if (!pager.atHome) pager.home();
      }}
      style={({ pressed }) => [
        [styles.titleArrow, themed.titleArrow],
        styles.backToday,
        onCard ? themed.cardArrow : null,
        pressed ? [themed.titleArrowDown, styles.backTodayDown] : null,
      ]}
      testID={testID}
    >
      <BackToTodayGlyph color={theme.ink.ink} />
    </Pressable>
  );
}

/** The card's title and its ⓘ in the row's lead (board round 78, `.cal-ct`): the dates are read out, not shown. */
function TitleLead({ node, scope, title, range }: BlockProps & { scope: BindScope; title: string; range: string }) {
  const { run, slug } = useTree();
  const theme = useTheme();
  const cardText = useCardText();
  const shown = useContext(PageShownContext);
  const was = useRef(shown);
  // The dates are no longer on show: say them when this page comes into view (the board's aria-live range).
  useEffect(() => {
    if (shown && !was.current && range) AccessibilityInfo.announceForAccessibility(range);
    was.current = shown;
  }, [shown, range]);
  // A template's preview has no app behind it, and nothing there explains itself on tap.
  const info = slug && Array.isArray(node.info) ? node.info : undefined;
  return (
    <View style={styles.titleWords}>
      <Text style={cardText.title} numberOfLines={1} accessibilityRole="header" testID={`${node.id}-title`}>
        {title}
      </Text>
      {info ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`About this pay month, ${range}`}
          onPress={() => run(info, scope)}
          hitSlop={6}
          style={styles.titleInfo}
          testID={`${node.id}-info`}
        >
          <InfoGlyph color={theme.secondaryText} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** The calendars' one row (v88): the title on the middle of ‹ ›, then the views' switch under it. */
function TitleHeader({ node, scope, title }: BlockProps & { scope: BindScope; title: string }) {
  const themed = useThemedStyles(makeThemed);
  const t = useTheme();
  const { today } = useTree();
  const pager = useContext(PagerStepContext);
  const unit = useUnit();
  const views = node.views as Views | undefined;
  const [view, setView] = useStateValue(views?.state);
  const onCard = useContext(OnCardContext);
  const { to } = (scope.page ?? {}) as { to?: string };
  const words = node.year && to ? withYear(title, to, today) : title;
  const options = views?.options.map((o) => ({ value: o.key, label: o.label })) ?? [];
  const keys = views?.options.map((o) => o.key) ?? [];
  const shown = typeof view === "string" && keys.includes(view) ? view : (keys[0] ?? "");
  const home = node.home as Home | undefined;
  return (
    <View style={styles.titleHead}>
      <View style={styles.titleRow}>
        {typeof node.title === "string" ? (
          <TitleLead node={node} scope={scope} title={node.title} range={words} />
        ) : (
          <View style={styles.titleWords}>
            <Text
              style={[styles.titleText, themed.titleText]}
              numberOfLines={1}
              accessibilityRole="header"
              tabular
              testID={`${node.id}-month`}
            >
              {words}
            </Text>
            {!home && typeof node.today === "string" && pager && !pager.atHome ? (
              <TodayButton label={node.today} onPress={pager.home} testID={`${node.id}-today`} />
            ) : null}
          </View>
        )}
        {home && pager ? <BackToToday home={home} pager={pager} testID={`${node.id}-back-today`} /> : null}
        {node.arrows && pager ? (
          <View style={styles.titleArrows}>
            <TitleArrow
              label={`Earlier ${unit}`}
              on={pager.canBack}
              onPress={() => pager.step(-1)}
              testID={`${node.id}-back`}
              back
            />
            <TitleArrow
              label={`Later ${unit}`}
              on={pager.canNext}
              onPress={() => pager.step(1)}
              testID={`${node.id}-next`}
              back={false}
            />
          </View>
        ) : null}
      </View>
      {views && options.length ? (
        <View style={styles.views}>
          <Segmented
            compact
            options={options}
            value={shown}
            onChange={(v) => setView(v)}
            track={onCard ? t.ink.surface2 : undefined}
            testID="cal-view-switch"
          />
        </View>
      ) : null}
    </View>
  );
}

/** The month over its lists' key, ‹ › beside both. */
function KeyHeader({ node, title }: BlockProps & { title: string }) {
  const themed = useThemedStyles(makeThemed);
  const toneColor = useToneColor();
  const pager = useContext(PagerStepContext);
  return (
    <View style={styles.keyed}>
      <View style={styles.keyTitle}>
        <Text style={[styles.name, themed.name]} accessibilityRole="header" testID={`${node.id}-month`}>
          {title}
        </Text>
        <View style={styles.key} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {(node.key as Key).map((k) => (
            <View key={k.label} style={styles.keyItem}>
              <View style={[styles.keyDot, { backgroundColor: toneColor(k.tone) }]} />
              <Text style={[styles.keyWord, themed.keyWord]}>{k.label}</Text>
            </View>
          ))}
        </View>
      </View>
      {node.arrows && pager ? <Arrows id={node.id} pager={pager} page /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 6, alignItems: "flex-start", marginTop: 8 },
  month: { flex: 1, minWidth: 0, paddingTop: 6, alignItems: "flex-start" },
  name: { fontFamily: FONTS.semibold, fontSize: 18, lineHeight: 24 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 34,
    marginTop: 8,
    paddingLeft: 14,
    paddingRight: 12,
    borderRadius: 999,
  },
  pillWords: { fontFamily: FONTS.medium, fontSize: 15, lineHeight: 20 },
  arrows: { flexDirection: "row", gap: 6 },
  arrow: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  arrowOff: { backgroundColor: "transparent", opacity: 0.45 },
  // `.pm`.
  page: { alignItems: "flex-start" },
  eyebrow: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20 },
  pageRow: { alignSelf: "stretch", flexDirection: "row", alignItems: "center", gap: 12 },
  pageTitle: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 2 },
  pageName: {
    flexShrink: 1,
    fontFamily: FONTS.semibold,
    fontSize: 26,
    lineHeight: 32,
    letterSpacing: -0.5,
  },
  info: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  pageArrows: { gap: 8 },
  pageArrow: { width: 32, height: 32, borderRadius: 16 },
  dates: { flexDirection: "row", alignItems: "center", gap: 4, height: 24, marginTop: 10 },
  datesWords: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 },
  // `.card.week .wk-head small`: the week's name, then Today 10 beside it.
  subRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  sub: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20 },
  // `.wk-today`: 24 high, 10 in at the sides, round, 600 13/24 in the app's ink on 14% of its colour.
  today: { height: 24, paddingHorizontal: 10, borderRadius: 12, justifyContent: "center" },
  todayDown: { opacity: 0.6 },
  todayWords: { fontFamily: FONTS.semibold, fontSize: 13, lineHeight: 24 },
  // `.wk-head`, `.tkey`.
  keyed: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  keyTitle: { flexShrink: 1 },
  key: { flexDirection: "row", gap: 12 },
  keyItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  keyDot: { width: 8, height: 8, borderRadius: 4 },
  keyWord: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 18 },
  // `.tcal .wk-head`, `.tmh`: the large line 40/44, the month and year 16/22 under it; ‹ › centred on the large line.
  dayRow: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12 },
  dayTitle: { flexShrink: 1, minWidth: 0 },
  // On iOS Geist's figures at 40 sit 4 pt higher in a 44 line than the prototype's CSS sets them: down to its place,
  // its line where it was.
  dayBig: {
    fontFamily: FONTS.semibold,
    fontSize: 40,
    lineHeight: 44,
    letterSpacing: -1.2,
    transform: [{ translateY: 4 }],
  },
  dayUnder: { fontFamily: FONTS.medium, fontSize: 16, lineHeight: 22 },
  dayArrows: { marginTop: 6 },
  // v88 `.wk-head`: the title 500 14/20 on the middle of ‹ › (32, 8 apart, round 10, `--surface`); the switch 8 under.
  titleHead: { alignSelf: "stretch" },
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 32 },
  titleWords: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 10 },
  titleText: { flexShrink: 1, fontFamily: FONTS.medium, fontSize: 14, lineHeight: 20 },
  // `#cal-head .info-btn`: 32, 5 over the title's line above and below.
  titleInfo: { width: 32, height: 32, marginVertical: -5, alignItems: "center", justifyContent: "center" },
  // `.wk-back`: the ‹ ›' button (titleArrow), 8 before them (`.wk-ctl`'s gap).
  backToday: { marginRight: -4 },
  backTodayDown: { transform: [{ scale: 0.94 }] },
  titleArrows: { flexDirection: "row", gap: 8 },
  titleArrow: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  titleArrowOff: { backgroundColor: "transparent", opacity: 0.45 },
  views: { marginTop: 8 },
});

// Colour only, one set per scheme (useThemedStyles).
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    name: { color: t.ink.ink },
    // `.cal-start`: the brand's tint with its words in `--brand-ink`, lifted in dark.
    pill: { backgroundColor: t.brandTint },
    pillWords: { color: t.brandInk },
    arrow: { backgroundColor: t.ink.bg },
    eyebrow: { color: t.secondaryText },
    pageName: { color: t.ink.ink },
    pageArrow: { backgroundColor: t.ink.surface },
    cardArrow: { backgroundColor: t.ink.bg },
    datesWords: { color: t.ink.ink2 },
    sub: { color: t.secondaryText },
    keyWord: { color: t.secondaryText },
    dayUnder: { color: t.ink.ink },
    titleText: { color: t.ink.ink },
    titleArrow: { backgroundColor: t.ink.surface },
    titleArrowDown: { backgroundColor: t.ink.surface2 },
  });
