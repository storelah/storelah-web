// Home's first page, the Shelf, where Home opens (the Templates board's v88: appsGrid, rounds 47 to 67): one white page,
// top to bottom the storelah wordmark with Ask AI on its row, a hairline, the reminders line, the shelf of posters with
// its dots, and Recently added. The dock stays over its foot.
//
// The reminders line is ./RemindersLine.tsx's ("You have 6 new reminders today", opening Notifications on Today); Ask
// AI is ./AskAi.tsx's; the shelf is ./Shelf.tsx's, one poster per app in the person's order and the Templates tile
// last; Recently added is ./RecentlyAdded.tsx's. With no app there is no reminders line, only the tile, and no list.
//
// A poster's figure is its template's words from GET /api/home/now (Expenses: what's left today in whole ringgit, "RM
// 12" over "left today"), or, for an app that keeps lists of to-dos, how many are still to do this week ("5" over "this
// week"), counted on the phone. A tap on the poster opens the app's page; its "+" opens the app's add form straight over
// Home, in the app's own look: "Add a to-do" on its first list, "Add a spend" on the table its Home lists its entries
// from. When Home's read fails the page says so, once, with Try Again, where the reminders line goes; when the apps
// themselves did not load (none kept from before), it says that there instead, and the shelf holds only the Templates
// tile. A read-only account's notice sits under the wordmark.
import { useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { ResponseOf } from "@storelah/shared/api/contracts";
import { wholeAmount } from "@storelah/shared/money/currency";

import { useClaudeConnected } from "@/features/app/ConnectSheet";
import { EntryDrawer, type DrawerTarget } from "@/features/record/RowDrawer";
import { useFlowToast } from "@/features/numbers/FlowToast";
import { ReadOnlyNotice } from "@/features/shell/ReadOnlyNotice";
import { failureText } from "@/lib/api/client";
import { useAppBundles, useApps } from "@/lib/api/queries/apps";
import { useHomeNow } from "@/lib/api/queries/home";
import { useSession } from "@/lib/auth/session";
import { LINKS } from "@/lib/links";
import { Banner } from "@/ui/Banner";
import { Wordmark } from "@/ui/BrandMarks";
import { LookProvider, lookOf, useShelfInk } from "@/ui/tokens";

import { AskAiButton, AskAiSheet } from "./AskAi";
import { HOME_HEAD, SHELF, WORDMARK } from "./layout";
import { RecentlyAdded } from "./RecentlyAdded";
import { RemindersLine } from "./RemindersLine";
import { Shelf, type PosterAction, type ShelfApp } from "./Shelf";
import { homeEntries } from "./today";
import { listsTodos, runsEngine, useUpNext, useWeekLeft } from "./up-next";

/** A poster's add, by what it adds to. */
export const ADD_WORDS = { money: "Add a spend", todo: "Add a to-do" } as const;
export const THIS_WEEK = "this week";

type App = ResponseOf<"apps">["apps"][number];

const NO_APPS: App[] = [];
const NO_POSTERS: ShelfApp[] = [];
const ADD: DrawerTarget = { kind: "add" };

/** A money figure whole, in any currency, as a poster shows it: "RM 12.40" reads "RM 12", "S$12.40" "S$12" (Math.floor). */
export function wholeFigure(figure: string | null): string | null {
  return figure === null ? null : wholeAmount(figure);
}

export type AppsPageProps = {
  /** Goes up each time Home's page is scrolled to its end: Recently added shows six more. */
  endSeq?: number;
};

export function AppsPage({ endSeq = 0 }: AppsPageProps) {
  const router = useRouter();
  const { top } = useSafeAreaInsets();
  const { state: session } = useSession();
  const list = useApps();
  const apps = list.data?.apps ?? NO_APPS;
  // The apps did not load and none are kept from before (a first launch offline, a failing server): nothing below can
  // be read without them, so the page says so where the reminders line goes and no block waits for posters that are not coming.
  const appsFailed = list.isError && !list.data;
  const { data, isError, isPending, refetch } = useHomeNow({ enabled: apps.length > 0 });
  // One read feeds the reminders line's failure and the posters' figures: failed, the page says so once, and the posters keep their names.
  const failed = isError && !data;
  const items = useUpNext();
  const ink = useShelfInk();
  const [asking, setAsking] = useState(false);
  const claude = useClaudeConnected().length > 0;
  // A poster's add: the add form on the app's table, over Home. The form draws from the app's tables, so the page reads
  // each app's bundle that has an add and the button waits for it; the drawer opens once, as the form, in the app's look.
  const [adding, setAdding] = useState<{ slug: string; table: string } | null>(null);
  // The app whose lists the week counts: the first that keeps lists of to-dos.
  const lister = useMemo(() => apps.find(listsTodos), [apps]);
  const addSlugs = useMemo(() => apps.filter((a) => runsEngine(a) || a === lister).map((a) => a.slug), [apps, lister]);
  const bundles = useAppBundles(addSlugs);
  const bundleOf = (slug: string) => bundles[addSlugs.indexOf(slug)];
  const say = useFlowToast((s) => s.say);
  // A poster opens the app's page (round 47), as every way into an app does.
  const openApp = useCallback((slug: string) => router.push(LINKS.app(slug)), [router]);
  const today = data?.day ?? "";
  const weekLeft = useWeekLeft(lister, today);

  /** The add on a poster: the form on `table`, once the app's bundle is here. */
  const addAction = (slug: string, table: string, label: string): PosterAction => {
    const read = bundleOf(slug);
    if (!read) return { kind: "wait" };
    const add = () => setAdding({ slug, table });
    // A failed read: the tap reads it again and opens the form once it's here, else says why.
    const retry = () => void read.refetch().then((r) => (r.data ? add() : say(failureText(r.error))));
    return read.data
      ? { kind: "add", label, onPress: add }
      : read.isError && !read.isFetching
        ? { kind: "add", label, onPress: retry }
        : { kind: "wait" };
  };

  const posterOf = (app: App): ShelfApp => {
    const card = data?.cards.find((c) => c.appSlug === app.slug);
    const base = { slug: app.slug, name: app.name, templateSlug: app.templateSlug };
    if (app === lister) {
      // Its first list, as its own add opens on.
      const table = homeEntries({ app })?.table ?? app.collections[0]?.key;
      return {
        ...base,
        figure: weekLeft === undefined ? null : String(weekLeft),
        caption: THIS_WEEK,
        action: table ? addAction(app.slug, table, ADD_WORDS.todo) : null,
      };
    }
    // Where "Add a spend" adds: the table its Home lists its entries from (`layout.home.entries`).
    const table = runsEngine(app) ? homeEntries({ app })?.table : undefined;
    return {
      ...base,
      figure: wholeFigure(card?.figure ?? null),
      caption: card?.caption ?? null,
      action: table ? addAction(app.slug, table, ADD_WORDS.money) : null,
    };
  };

  const addingBundle = adding ? bundleOf(adding.slug)?.data : undefined;
  const none = !!list.data && apps.length === 0;

  return (
    <View testID="home-apps-page">
      <View style={[styles.head, { paddingTop: top + HOME_HEAD.belowStatusBar + HOME_HEAD.padTop }]}>
        <View style={styles.headRow}>
          <View style={styles.wordmark} testID="home-title">
            <Wordmark height={WORDMARK.height} testID="home-wordmark" />
          </View>
          <AskAiButton connected={claude} onPress={() => setAsking(true)} />
        </View>
        {/* `.hhead::after`: a hairline across the gutters, 14 under the row. */}
        <View style={[styles.hairline, { backgroundColor: ink.line }]} testID="home-head-line" />
      </View>
      {session === "readOnly" ? (
        <View style={styles.notice}>
          <ReadOnlyNotice />
        </View>
      ) : null}
      {/* With no app the line has nothing to count: the Templates tile is the one way in. */}
      {none ? null : (
        <View style={styles.reminders} testID="home-apps-panel">
          {appsFailed ? (
            <Banner
              tone="bad"
              title="Your apps did not load"
              message="Check your connection, then try again."
              action={{ label: "Try Again", onPress: () => void list.refetch() }}
              testID="home-apps-list-error"
            />
          ) : failed ? (
            <Banner
              tone="bad"
              title="Home did not load"
              message="Check your connection, then try again."
              action={{ label: "Try Again", onPress: () => void refetch() }}
              testID="home-apps-error"
            />
          ) : (
            <RemindersLine count={items ? items.length : null} />
          )}
        </View>
      )}
      <Shelf
        apps={list.data ? apps.map(posterOf) : appsFailed ? NO_POSTERS : null}
        waiting={apps.length > 0 && isPending}
        onOpen={openApp}
        onTemplates={() => router.push(LINKS.templates)}
      />
      <RecentlyAdded endSeq={endSeq} />
      {asking ? <AskAiSheet onClose={() => setAsking(false)} /> : null}
      {adding && addingBundle ? (
        <LookProvider look={lookOf(addingBundle.app.templateSlug)}>
          <EntryDrawer bundle={addingBundle} table={adding.table} target={ADD} onClose={() => setAdding(null)} />
        </LookProvider>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // `.hhead`: 4 in at the top, the page's 20 gutter; its one row as tall as the 44 pt Ask AI, the wordmark at the left.
  head: { paddingHorizontal: SHELF.gutter },
  headRow: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12 },
  // 14 under the row (the head's 2 gap and the line's 12), 1 high.
  hairline: { height: 1, marginTop: 14 },
  // `.site.wm`: the Large Title's 41 pt line 2 under the row's top, the wordmark 4.26 under the line's top.
  wordmark: {
    alignSelf: "flex-start",
    height: WORDMARK.line,
    marginTop: HOME_HEAD.titleTop,
    paddingTop: WORDMARK.top,
    marginBottom: HOME_HEAD.arrow - HOME_HEAD.titleTop - WORDMARK.line,
  },
  notice: { paddingHorizontal: SHELF.gutter, paddingBottom: 6 },
  // `.dofirst.wv`: 18 under the hairline (the head's 16 foot and its 2 gap), in the page's 20 gutter.
  reminders: { marginTop: 18, paddingHorizontal: SHELF.gutter },
});
