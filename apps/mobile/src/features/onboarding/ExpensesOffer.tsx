// "Set up Expenses" (round 93, the founder's 6 Dec: "the setup poster should only show as popups instead when they open
// up the app ... Push them to onboard. They have two options: Setup now, Later. Where later -> default values for
// expenses"). Once per account (./seen.ts `expensesOffer`), over Home, for an account without Expenses; the first-open
// tour waits until it is answered (./Tour.tsx).
//   Set up now: Expenses' setup at its first step, as its template page's "Use this template" opens it (`openSetup`);
//     finishing it lands Home with Expenses there.
//   Later: Expenses made at once from EXPENSES_LATER (RM 3,000 on the 25th, no commitments, nothing saved) through the
//     same setup route the steps end with. While it saves, Later shows the working spinner; a failure says why in the
//     sheet and Later tries again with the same client key, so a reply that never came makes one app.
// Either answer is noted when it has worked (the setup opened, or Expenses made); leaving the app with it up isn't one.
//
// The look (board v127 round 94, the founder: "remove all, i hate it"; "bold not required"; round 96: "bold"): a tall
// sheet rising over Home (`.sheet-up.es-sheet`, 8 by 20 in, 38 under, 28 corners at the top) with Expenses' poster on it
// as an example, 208 tall ("RM 9.50 spent today", worked out from the template's sample, and the small "Example" word in
// the poster's ink at its foot), 18 under the grabber; the title 20 under it in 600 28/34; 24 under that, Set up now
// (52 tall, 12 corners, brand blue, 600 17/22) and Later in ink (44 tall, 500 17/22), 4 apart. No line of words under
// the title. Motion: the sheet's rise and the scrim's fade (260 ms); Reduce Motion: at once. VoiceOver: a modal named by
// its title. Tapping outside or Android's back does nothing: it is answered with one of its two buttons.
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, Modal, StyleSheet, View } from "react-native";
import Animated, { FadeIn, SlideInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EXPENSES_LATER } from "@storelah/shared/templates/expenses";

import { SHELF } from "@/features/home/layout";
import { Glyph, PLUS_DISC, PosterFace, type ShelfApp } from "@/features/home/Shelf";
import { FOOT_PAD } from "@/features/setup/parts";
import { openSetup } from "@/features/setup/draft";
import { previewPoster } from "@/features/templates/HomePreview";
import { specOf } from "@/features/templates/preview";
import { ApiFailure, failureText } from "@/lib/api/client";
import { qk } from "@/lib/api/queries/keys";
import { useTemplate, useTemplateSetup, yoursNow, type TemplateDetail } from "@/lib/api/queries/templates";
import { LINKS } from "@/lib/links";
import { haptic } from "@/ui/haptics";
import { EASE_PAGER } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { CapTextScale, Text } from "@/ui/Text";
import { FONTS, lookOf, ON_BRAND, ON_POSTER, useTheme } from "@/ui/tokens";

import { EXPENSES_TEMPLATE } from "./script";
import { markSeen } from "./seen";

/** The sheet's words (the founder's, 6 Dec; board v127 round 94: no line under the title). */
export const OFFER_WORDS = {
  title: "Set up Expenses",
  now: "Set up now",
  later: "Later",
  example: "Example",
} as const;

/** The sheet's measures (board v127 `.es-sheet`, `.poster`, `.sht`, `.shb`, `.es-pb`, `.es-tb`). */
export const OFFER = {
  padTop: 8,
  side: 20,
  /** Under Later: the sheet's 38 (`.es-sheet`), more over a taller home indicator. */
  padBottom: 38,
  radius: 28,
  grabUnder: 18,
  poster: 208,
  titleTop: 20,
  buttonsTop: 24,
  buttonsGap: 4,
  now: 52,
  nowRadius: 12,
  later: 44,
  ex: 16,
  enterMs: 260,
} as const;

/** The example's rings, further out than a shelf poster's (`.es-sheet .poster::before`: right and top -131, 242 across). */
const EXAMPLE_RINGS_AT = { right: -10, top: -10 } as const;

export type ExpensesOfferProps = {
  userId: string;
  /** Set up now is opening the setup: the tour waits until Home has been left for it (./Tour.tsx). */
  onOpenSetup: () => void;
};

export function ExpensesOffer({ userId, onOpenSetup }: ExpensesOfferProps) {
  const router = useRouter();
  const client = useQueryClient();
  const theme = useTheme();
  const { ink } = theme;
  const { bottom } = useSafeAreaInsets();
  // Read while it shows, so Set up now opens the setup at once; a read that failed is tried again on the tap.
  const template = useTemplate(EXPENSES_TEMPLATE);
  const later = useTemplateSetup(EXPENSES_TEMPLATE);
  // One key for this sheet's Later: tried again, it finds the app a lost reply made.
  const [clientKey] = useState(() => randomUUID());
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  const working = opening || later.isPending;
  // The example: Expenses' poster on the template's sample day ("RM 9.50 spent today"), a block where its figure goes
  // while the template is read.
  const example = useMemo<ShelfApp>(() => {
    const spec = template.data ? specOf(template.data.template) : null;
    const poster = spec ? previewPoster(spec, EXPENSES_TEMPLATE) : null;
    return {
      ...(poster ?? { name: "Expenses", figure: null, caption: null }),
      slug: "expenses-example",
      templateSlug: EXPENSES_TEMPLATE,
      action: null,
    };
  }, [template.data]);
  const look = lookOf(EXPENSES_TEMPLATE).poster;

  const failed = (e: unknown) => {
    haptic.error();
    setError(failureText(e));
  };

  const setUpNow = () => {
    if (working) return;
    setError("");
    const open = (detail: TemplateDetail) => {
      const first = specOf(detail.template)?.setup?.steps[0]?.id;
      onOpenSetup();
      if (first) openSetup(router, EXPENSES_TEMPLATE, first);
      else router.push(LINKS.template(EXPENSES_TEMPLATE));
      markSeen("expensesOffer", userId);
    };
    if (template.data) return open(template.data);
    setOpening(true);
    void template.refetch().then((r) => {
      setOpening(false);
      if (r.data) open(r.data);
      else failed(r.error);
    });
  };

  const setUpLater = () => {
    if (working) return;
    setError("");
    // The apps and Home are read again before it closes (useTemplateSetup), so the tour after it finds Expenses. With
    // Expenses among the apps this popup unmounts, often before the setup's own callbacks have run, and TanStack skips a
    // `mutate` callback once its component is gone (the simulator: Expenses made, the answer never noted): so the
    // answer is noted on `mutateAsync`'s promise, which settles either way.
    later.mutateAsync({ answers: EXPENSES_LATER, clientKey }).then(
      () => {
        haptic.success();
        markSeen("expensesOffer", userId);
      },
      async (e: unknown) => {
        // Expenses was set up meanwhile (another device): that one is theirs, and the offer is answered.
        const yours = e instanceof ApiFailure && e.status === 409 ? await yoursNow(client, EXPENSES_TEMPLATE) : null;
        if (!yours) return failed(e);
        await client.invalidateQueries({ queryKey: qk.apps });
        markSeen("expensesOffer", userId);
      },
    );
  };

  return (
    // Android's back answers nothing: one of the two buttons does.
    <Modal transparent visible animationType="none" onRequestClose={() => {}} statusBarTranslucent>
      <View style={styles.root}>
        <Animated.View
          entering={FadeIn.duration(OFFER.enterMs)}
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: theme.scrim }]}
          testID="expenses-offer-scrim"
        />
        <Animated.View
          entering={SlideInDown.duration(OFFER.enterMs).easing(EASE_PAGER)}
          accessibilityViewIsModal
          accessibilityLabel={OFFER_WORDS.title}
          style={[
            styles.sheet,
            { backgroundColor: ink.bg, paddingBottom: Math.max(bottom + OFFER.padBottom - FOOT_PAD, OFFER.padBottom) },
          ]}
          testID="expenses-offer"
        >
          <View style={[styles.grab, { backgroundColor: ink.lineStrong }]} />
          <View
            style={[styles.poster, { backgroundColor: look.bg }]}
            accessible
            accessibilityRole="image"
            accessibilityLabel={`Example: ${[example.name, example.figure, example.caption].filter(Boolean).join(", ")}`}
            testID="expenses-offer-poster"
          >
            <PosterFace app={example} waiting={template.isPending} ringsAt={EXAMPLE_RINGS_AT} />
            <View style={[styles.plus, { backgroundColor: look.chip }]}>
              <Glyph name="plus" size={PLUS_DISC.glyph} color={ON_POSTER.white} />
            </View>
            <Text style={[styles.ex, { color: look.ink }]}>{OFFER_WORDS.example}</Text>
          </View>
          <CapTextScale max={1.3}>
            <Text accessibilityRole="header" style={[styles.title, { color: ink.ink }]}>
              {OFFER_WORDS.title}
            </Text>
            {error ? (
              <Text
                accessibilityLiveRegion="polite"
                style={[styles.error, { color: ink.bad }]}
                testID="expenses-offer-error"
              >
                {error}
              </Text>
            ) : null}
            <View style={styles.buttons}>
              <PressableScale
                onPress={setUpNow}
                disabled={working}
                accessibilityRole="button"
                accessibilityLabel={OFFER_WORDS.now}
                accessibilityState={{ busy: opening, disabled: working }}
                style={[styles.now, { backgroundColor: theme.brand }]}
                testID="expenses-offer-now"
              >
                {opening ? (
                  <ActivityIndicator color={ON_BRAND} testID="expenses-offer-opening" />
                ) : (
                  <Text style={styles.nowWords}>{OFFER_WORDS.now}</Text>
                )}
              </PressableScale>
              <PressableScale
                onPress={setUpLater}
                disabled={working}
                feedback="opacity"
                accessibilityRole="button"
                accessibilityLabel={OFFER_WORDS.later}
                accessibilityState={{ busy: later.isPending, disabled: working }}
                style={styles.later}
                testID="expenses-offer-later"
              >
                {later.isPending ? (
                  <ActivityIndicator color={ink.ink} testID="expenses-offer-saving" />
                ) : (
                  <Text style={[styles.laterWords, { color: ink.ink }]}>{OFFER_WORDS.later}</Text>
                )}
              </PressableScale>
            </View>
          </CapTextScale>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  sheet: {
    paddingTop: OFFER.padTop,
    paddingHorizontal: OFFER.side,
    borderTopLeftRadius: OFFER.radius,
    borderTopRightRadius: OFFER.radius,
    borderCurve: "continuous",
    boxShadow: "0px -8px 30px rgba(0, 0, 0, 0.12)",
  },
  grab: { alignSelf: "center", width: 36, height: 5, borderRadius: 3, marginBottom: OFFER.grabUnder },
  // The shelf's poster (`.poster`: 16 in, 20 corners, its rings cut to it) at the sheet's width, 208 tall.
  poster: {
    height: OFFER.poster,
    padding: SHELF.pad,
    borderRadius: SHELF.radius,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  // Its "+", drawn and taking no touch (`.po-acts` inert).
  plus: {
    position: "absolute",
    top: PLUS_DISC.inset,
    right: PLUS_DISC.inset,
    width: PLUS_DISC.size,
    height: PLUS_DISC.size,
    borderRadius: PLUS_DISC.size / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  // `.ex`: 16 in from the poster's foot and right, 500 13/16.
  ex: {
    position: "absolute",
    right: OFFER.ex,
    bottom: OFFER.ex,
    fontFamily: FONTS.medium,
    fontSize: 13,
    lineHeight: 16,
  },
  // `.sht`: the weight every sheet title has (round 96), 28/34.
  title: { marginTop: OFFER.titleTop, fontFamily: FONTS.semibold, fontSize: 28, lineHeight: 34, letterSpacing: -0.56 },
  error: { marginTop: 8, fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20 },
  buttons: { marginTop: OFFER.buttonsTop, gap: OFFER.buttonsGap },
  now: {
    height: OFFER.now,
    borderRadius: OFFER.nowRadius,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  nowWords: { fontFamily: FONTS.semibold, fontSize: 17, lineHeight: 22, color: ON_BRAND },
  later: { height: OFFER.later, alignItems: "center", justifyContent: "center" },
  laterWords: { fontFamily: FONTS.medium, fontSize: 17, lineHeight: 22 },
});
