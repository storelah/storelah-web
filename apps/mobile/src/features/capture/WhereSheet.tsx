// "Where should this go?" (board v99, SD1; round 73's "Fits no app"): the dock mic heard words that fit none of the
// person's apps ("Blood pressure 120 over 80 this morning"; the capture ended `no_place`). The capture card goes after
// Understanding and this sheet opens over the page, in the day sheet's shell (grab, the 22/28 title, the words as its
// grey sub line, ✕), with one `.picks` row per app that has an add form (the poster's "+": To-do's new to-do on its
// first list, Expenses' add spend on the table its Home lists). A row opens that app's own add drawer, its first field
// (What) holding the whole sentence: the form's own limit and Save's check say when it is too long, nothing cuts it.
// Save is that form's save (a form entry, `source: "form"`). Closing this sheet, or the add drawer without saving, says
// "Not saved".
//
// The capture itself is already settled: the server ended it `failed` with `no_place`, never held, so it never counts
// as Unsaved (the bell's dot) and Notifications words it "Fits no app".
import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

import { tableDataOf } from "@storelah/shared/templates/data-view";

import { homeEntries } from "@/features/home/today";
import { listsTodos, runsEngine } from "@/features/home/up-next";
import { useFlowToast } from "@/features/numbers/FlowToast";
import { PickRow } from "@/features/numbers/ChangeFlow";
import { RowDrawer } from "@/features/record/RowDrawer";
import { Drawer } from "@/features/setup/Drawer";
import { useAppBundle, useApps } from "@/lib/api/queries/apps";
import { useSession } from "@/lib/auth/session";
import { LookProvider, lookOf, useInk } from "@/ui/tokens";

/** What a close without a save says (board v99: the sheet's ✕, its scrim, or the add drawer closed unsaved). */
export const NOT_SAVED = "Not saved";
export const WHERE_TITLE = "Where should this go?";

type App = NonNullable<ReturnType<typeof useApps>["data"]>["apps"][number];

/** The table an app's add form adds to, as its poster's "+" opens it; null for an app with none. */
export function addTableOf(app: App): string | null {
  if (listsTodos(app)) return homeEntries({ app })?.table ?? app.collections[0]?.key ?? null;
  if (runsEngine(app)) return homeEntries({ app })?.table ?? null;
  return null;
}

export function WhereSheet({ words, onClose }: { words: string; onClose: () => void }) {
  const ink = useInk();
  const list = useApps();
  const say = useFlowToast((s) => s.say);
  const places = useMemo(
    () =>
      (list.data?.apps ?? []).flatMap((app) => {
        const table = addTableOf(app);
        return table ? [{ app, table }] : [];
      }),
    [list.data],
  );
  // Other words that fit no app (a later capture, the sheet still up) draw it afresh (CaptureEndings keys it by them):
  // the choice again, never the last pick's form.
  const [picked, setPicked] = useState<{ slug: string; table: string } | null>(null);
  const notSaved = () => {
    say(NOT_SAVED);
    onClose();
  };
  if (picked)
    return (
      <AddWith slug={picked.slug} table={picked.table} words={words} onClose={onClose} onBack={() => setPicked(null)} />
    );
  return (
    <Drawer title={WHERE_TITLE} sub={words} small onClose={notSaved} testID="where-sheet">
      <View style={[styles.picks, { backgroundColor: ink.surface }]}>
        {places.map(({ app, table }, i) => (
          <PickRow
            key={app.slug}
            title={app.name}
            onPress={() => setPicked({ slug: app.slug, table })}
            last={i === places.length - 1}
            testID={`where-${app.slug}`}
          />
        ))}
      </View>
    </Drawer>
  );
}

/**
 * The picked app's own add drawer, its first field holding the words, once its bundle is here (read again if it isn't);
 * a bundle that does not load, or holds no such table any more, goes back to the choice (never a sheet left open with
 * nothing drawn). Closed without a save: "Not saved".
 */
function AddWith({
  slug,
  table,
  words,
  onClose,
  onBack,
}: {
  slug: string;
  table: string;
  words: string;
  onClose: () => void;
  onBack: () => void;
}) {
  const bundle = useAppBundle(slug);
  const { state } = useSession();
  const say = useFlowToast((s) => s.say);
  const added = useRef(false);
  const data = bundle.data;
  const col = data?.collections.find((c) => c.key === table);
  const first = data ? tableDataOf(data.app.config)[table]?.add?.fields[0]?.field : undefined;
  const preset = useMemo(() => (first ? { [first]: words } : undefined), [first, words]);
  const failed = (bundle.isError && !data) || (!!data && !col);
  useEffect(() => {
    if (failed) onBack();
  }, [failed, onBack]);
  if (!data || !col) return null;
  return (
    <LookProvider look={lookOf(data.app.templateSlug)}>
      <RowDrawer
        bundle={data}
        col={col}
        target={{ kind: "add", preset }}
        canEdit={state === "ready"}
        onAdded={() => {
          added.current = true;
        }}
        onClose={() => {
          // The form calls its close before it says it added (RowDrawer EntrySheet's save): wait a turn to know.
          setTimeout(() => {
            if (!added.current) say(NOT_SAVED);
          }, 0);
          onClose();
        }}
      />
    </LookProvider>
  );
}

const styles = StyleSheet.create({
  // `.picks`: the surface, round 20, 16 in, as "Money every month" draws its rows (ChangeFlow.tsx PickRow).
  picks: { borderRadius: 20, paddingHorizontal: 16 },
});
