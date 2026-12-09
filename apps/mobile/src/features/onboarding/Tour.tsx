// The first open's guide (board v127 rounds 94-96, poc.html `GUIDE`, onb* and `.onb` CSS): once per account
// (./seen.ts), after sign-in (and the invite code, for an account not yet admitted) on Home. An account without
// Expenses is first offered it, once, in the "Set up Expenses" popup (./ExpensesOffer.tsx), and the guide waits until
// that is answered and Home is in front with Expenses on it: never under the popup, nor over the setup it opens.
//
// One Messenger-blue bubble by the one thing to do, everything else under the guide's scrim and frozen; each step moves
// on when it is done (./script.ts guideAfter, checked every POLL_MS here):
//   talk "Hold the mic and say “Lunch 12”": the dock's own listening UI plays it (./recorder.ts), the guide stepping
//     aside while the mic works (that UI is drawn under this layer); Lunch lands in Expenses and leads Recently added.
//   fix "Tap Lunch" (a band the screen's width at the row's height); edit "Tap Edit and say “Make it 15”"; send "Then tap
//     Send" (while it records); close "Close it": the preview stays open after the change, so the person closes it.
//     These three are drawn inside the preview's Modal (./Guide.tsx TourOver, in RowDrawer's `over`, under the voice's
//     own layer), its own dim stepping back.
//   open "Tap Expenses"; then four card steps on its Overview, each scrolled under the bar and cut out in its card's
//     section, one line and Next (a tap anywhere moves on too), on the sample account's data, marked once "Example"
//     (useLentOverview: lent for display only, never written anywhere); back "Go back".
//   ai "Tap your profile to connect Claude or ChatGPT" with Not now (a tap anywhere ends it as Not now does); ai2 "Tap
//     Connected AIs"; here "Connect Claude or ChatGPT here anytime." with Back to Home, the cut-out round both connect
//     cards: Back to Home ends it on Home, a tap elsewhere ends it there, a tap inside does its real action and ends it.
// Skip, top right over the profile button, ends it on Home. For MUTE_MS after it ends, a tap reaches nothing. Leaving
// the app ends it unseen, so it starts again next time. Example only: Lunch and its change stay on the phone (the API
// client refuses anything about an example row) and go when it ends.
//
// Motion: the layer fades in 220 ms (Reduce Motion 90), each bubble rises 8 and fades in 400 ms on (.2,.8,.2,1) (Reduce
// Motion: a 120 ms fade), the cut-out fades .26 s as the scrim lifts or comes back, the end fades 160 ms (90).
import { useQueryClient } from "@tanstack/react-query";
import { usePathname } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { AppState, BackHandler, StyleSheet, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";

import { CHANGED, markChange } from "@/features/capture/change-wash";
import { useUndo } from "@/features/shell/UndoRing";
import { useApps } from "@/lib/api/queries/apps";
import { qk } from "@/lib/api/queries/keys";
import { useSession } from "@/lib/auth/session";
import { useDockStore } from "@/store/dock";
import { useDockTargetStore } from "@/store/dock-target";
import { useHomeStore } from "@/store/home";

import { ExpensesOffer } from "./ExpensesOffer";
import { GuideLayer, POLL_MS, useEnd } from "./Guide";
import { EXPENSES_TEMPLATE, hasExpenses, TOUR_FIX, tourCanStart, type GuideWorld } from "./script";
import { sendSeen, seenUnsent, useSeenDue, type Once } from "./seen";
import { lunchId, startTour, tick, tourNow, undoFix, useTour } from "./store";

/**
 * Mounted once over the root stack (app/_layout.tsx): offers Expenses when that is due, starts the guide when it is due,
 * reads the app for it, and draws it while no preview is open (TourOver draws it in the preview).
 */
export function TourHost() {
  const { state, me } = useSession();
  const queryClient = useQueryClient();
  const readyMe = state === "ready" ? me : undefined;
  const due = useSeenDue("tour", readyMe);
  const offerDue = useSeenDue("expensesOffer", readyMe);
  const on = useTour((s) => s.on);
  const preview = useTour((s) => s.preview);
  const focused = useHomeStore((s) => s.focused);
  const apps = useApps({ enabled: state === "ready" }).data?.apps;

  // "Set up Expenses" first, once Home is in front (never while the apps are read or failed): only for an account
  // without Expenses. Set up now holds the guide back until Home has been left for the setup, so it never starts in the
  // moment before the setup slides in.
  const offer = offerDue && !!apps && !hasExpenses(apps);
  const [opening, setOpening] = useState(false);
  useEffect(
    () =>
      useHomeStore.subscribe((now, was) => {
        if (was.focused && !now.focused) setOpening(false);
      }),
    [],
  );

  // Once Home is in front with Expenses on it and nothing offered, the guide starts over it (it never interrupts
  // anything else). Left mid-way, it isn't seen: it starts again from its first step once the app is back in front.
  const ready = !!apps && tourCanStart(apps) && !offer && !opening;
  const [away, setAway] = useState(AppState.currentState === "background");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => setAway(s === "background"));
    return () => sub.remove();
  }, []);
  const idle = useDockStore((s) => s.phase === "idle");
  useEffect(() => {
    if (due && !on && focused && ready && !away && idle) startTour();
  }, [due, on, focused, ready, away, idle]);

  // Seen on this device but not yet on the account (just answered, or ended offline): sent until it lands, as consent is.
  const userId = me?.user.id;
  const tourUnsent = seenUnsent("tour", me) && !on;
  const offerUnsent = seenUnsent("expensesOffer", me);
  useEffect(() => {
    if (!userId) return;
    const send = (what: Once) =>
      void sendSeen(what, userId).then((ok) => {
        if (ok) void queryClient.invalidateQueries({ queryKey: qk.me });
      });
    if (tourUnsent) send("tour");
    if (offerUnsent) send("expensesOffer");
  }, [tourUnsent, offerUnsent, userId, queryClient]);

  if (!userId) return null;
  if (on)
    return (
      <>
        <GuideReader expensesSlug={apps?.find((a) => a.templateSlug === EXPENSES_TEMPLATE)?.slug} />
        <GuideEnds expensesSlug={apps?.find((a) => a.templateSlug === EXPENSES_TEMPLATE)?.slug} />
        {preview ? null : <GuideLayer where="root" />}
      </>
    );
  return (
    <>
      <MuteShield />
      {offer && focused && !away && !opening ? (
        <ExpensesOffer userId={userId} onOpenSetup={() => setOpening(true)} />
      ) : null}
    </>
  );
}

/** Where the person is, for the guide (GuideWorld's route), from the path and Home's focus. */
export function routeOf(pathname: string, homeFocused: boolean, expensesSlug: string | undefined): GuideWorld["route"] {
  if (pathname === "/apps") return homeFocused ? "home" : "other";
  if (expensesSlug && pathname === `/apps/${expensesSlug}`) return "app";
  if (pathname === "/settings") return "settings";
  if (pathname === "/settings/connected-ais") return "connected";
  return "other";
}

/** Reads the app every POLL_MS and moves the step on once its action is done (board onbTick). */
function GuideReader({ expensesSlug }: { expensesSlug: string | undefined }) {
  const pathname = usePathname();
  const reduced = useReducedMotion();
  const read = useRef({ pathname, expensesSlug, reduced });
  useEffect(() => {
    read.current = { pathname, expensesSlug, reduced };
  });
  useEffect(() => {
    const check = () => {
      const s = useTour.getState();
      const id = lunchId(s.rows);
      const phase = useDockStore.getState().phase;
      const r = read.current;
      tick(
        {
          route: routeOf(r.pathname, useHomeStore.getState().focused, r.expensesSlug),
          preview: !!id && s.preview === id,
          phase: phase === "idle" ? "idle" : phase === "recording" ? "recording" : "busy",
          changing: !!id && useDockTargetStore.getState().changing === id,
          lunch: id ? Number(s.rows[0].row.data.amount) : null,
        },
        !!r.reduced,
      );
    };
    check();
    const timer = setInterval(check, POLL_MS);
    return () => clearInterval(timer);
  }, []);
  return null;
}

/** What ends it from outside its bubble: leaving the app, Android's back, and Lunch's change offers Undo meanwhile. */
function GuideEnds({ expensesSlug }: { expensesSlug: string | undefined }) {
  const end = useEnd();
  // Lunch lands in Expenses: Home's shelf glides to its poster, as a capture's does (the board's micSetDown), and Lunch
  // leads Recently added.
  useEffect(
    () =>
      useTour.subscribe((now, was) => {
        if (now.rows.length > was.rows.length && expensesSlug) useHomeStore.getState().landOn(expensesSlug);
      }),
    [expensesSlug],
  );
  // Lunch's change is a change as a voice edit's is (CaptureEndings): "Changed" on the undo ring, whose Undo puts RM 12
  // back. The ring goes with the guide.
  useEffect(() => {
    const off = useTour.subscribe((now, was) => {
      const after = now.rows[0]?.row;
      const before = was.rows[0]?.row;
      if (!after || !before || after.id !== before.id || after.data.amount === before.data.amount) return;
      if (after.data.amount !== TOUR_FIX.amount) return;
      markChange(after.id, before.data);
      useUndo.getState().offerUndo(CHANGED, undoFix);
    });
    return () => {
      off();
      useUndo.getState().withdraw(undoFix);
    };
  }, []);
  // Leaving the app ends it: its example row never outlives it, and it isn't seen.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "background") end("left");
    });
    return () => sub.remove();
  }, [end]);
  // Android's back is Skip. While the mic listens it is the dock's first (registered before this one, so asked after
  // it): that back throws the take away, as it does anywhere.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (useDockStore.getState().phase !== "idle") return false;
      end("home");
      return true;
    });
    return () => sub.remove();
  }, [end]);
  return null;
}

/** For MUTE_MS after the guide ends, a tap reaches nothing (board onbMute), so a double tap can't open what's under it. */
function MuteShield() {
  const until = useTour((s) => s.mutedUntil);
  const [, redraw] = useState(0);
  const left = until - tourNow();
  useEffect(() => {
    if (left <= 0) return;
    const timer = setTimeout(() => redraw((n) => n + 1), left);
    return () => clearTimeout(timer);
  }, [left]);
  return left > 0 ? (
    <View style={StyleSheet.absoluteFill} onStartShouldSetResponder={() => true} testID="tour-mute" />
  ) : null;
}
