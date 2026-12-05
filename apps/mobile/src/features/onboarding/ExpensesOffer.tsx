// "Set up Expenses" (round 93, the founder's 6 Dec: "the setup poster should only show as popups instead when they open
// up the app ... Push them to onboard. They have two options: Setup now, Later. Where later -> default values for
// expenses"). Once per account (./seen.ts `expensesOffer`), over Home, for an account without Expenses; the first-open
// tour waits until it is answered (./Tour.tsx).
//   Set up now: Expenses' setup at its first step, as its template page's "Use this template" opens it (`openSetup`);
//     finishing it lands Home with Expenses there.
//   Later: Expenses made at once from EXPENSES_LATER (RM 3,000 on the 25th, no commitments, nothing saved) through the
//     same setup route the steps end with. While it saves, Later shows the working spinner; a failure says why in the
//     popup and Later tries again with the same client key, so a reply that never came makes one app.
// Either answer is noted when it has worked (the setup opened, or Expenses made); leaving the app with it up isn't one.
//
// The look is the app's alert (board `.alert`; ui/DatePopup.tsx's frame): 300 wide (16 clear of a narrower screen's
// sides), radius 28 on the page's white (the raised grey in dark), 22 over and 18 round its content, centred; the title
// 600 17/22, one 15/20 line in ink-2, then 12 down the brand-blue primary 48 tall and Later in plain grey words under it,
// as the tour card's Connect · Later. Motion: the alert's entrance, 220 ms from scale 1.06 and clear, the scrim fading in
// with it; Reduce Motion: at once. VoiceOver: a modal named by its title. Tapping outside or Android's back does nothing:
// it is answered with one of its two buttons.
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Modal, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";

import { EXPENSES_LATER } from "@storelah/shared/templates/expenses";

import { openSetup } from "@/features/setup/draft";
import { specOf } from "@/features/templates/preview";
import { ApiFailure, failureText } from "@/lib/api/client";
import { qk } from "@/lib/api/queries/keys";
import { useTemplate, useTemplateSetup, yoursNow, type TemplateDetail } from "@/lib/api/queries/templates";
import { LINKS } from "@/lib/links";
import { Button } from "@/ui/Button";
import { DATE_POPUP } from "@/ui/DatePopup";
import { haptic } from "@/ui/haptics";
import { EASE_PAGER } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { CapTextScale, Text } from "@/ui/Text";
import { FONTS, TEXT, useTheme } from "@/ui/tokens";

import { EXPENSES_TEMPLATE } from "./script";
import { markSeen } from "./seen";

/** The popup's words (the founder's, 6 Dec; COPY.md's voice). */
export const OFFER_WORDS = {
  title: "Set up Expenses",
  line: "See what you can spend each day.",
  now: "Set up now",
  later: "Later",
} as const;

/** The alert's measures (`.alert`, `.al-btns`, `.ac-btn`). */
export const OFFER = { width: 300, side: 16, padTop: 22, pad: 18, gap: 6, buttonsTop: 12, button: 48 } as const;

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
  const reduced = useReducedMotion();
  const { width } = useWindowDimensions();
  // Read while it shows, so Set up now opens the setup at once; a read that failed is tried again on the tap.
  const template = useTemplate(EXPENSES_TEMPLATE);
  const later = useTemplateSetup(EXPENSES_TEMPLATE);
  // One key for this popup's Later: tried again, it finds the app a lost reply made.
  const [clientKey] = useState(() => randomUUID());
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  const working = opening || later.isPending;

  const shown = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (!reduced) shown.set(withTiming(1, { duration: DATE_POPUP.enterMs, easing: EASE_PAGER }));
  }, [reduced, shown]);
  const dim = useAnimatedStyle(() => ({ opacity: shown.get() }));
  const enter = useAnimatedStyle(() => ({
    opacity: shown.get(),
    transform: [{ scale: DATE_POPUP.enterScale - (DATE_POPUP.enterScale - 1) * shown.get() }],
  }));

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
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: theme.scrim }, dim]}
          testID="expenses-offer-scrim"
        />
        <Animated.View
          accessibilityViewIsModal
          accessibilityLabel={OFFER_WORDS.title}
          style={[
            styles.card,
            {
              width: Math.min(OFFER.width, width - 2 * OFFER.side),
              backgroundColor: theme.dark ? ink.surface : ink.bg,
            },
            enter,
          ]}
          testID="expenses-offer"
        >
          <CapTextScale max={1.3}>
            <Text accessibilityRole="header" style={[styles.title, { color: ink.ink }]}>
              {OFFER_WORDS.title}
            </Text>
            <Text style={[styles.line, { color: ink.ink2 }]}>{OFFER_WORDS.line}</Text>
            {error ? (
              <Text
                accessibilityLiveRegion="polite"
                style={[styles.line, { color: ink.bad }]}
                testID="expenses-offer-error"
              >
                {error}
              </Text>
            ) : null}
            <View style={styles.buttons}>
              <Button
                label={OFFER_WORDS.now}
                variant="brand"
                onPress={setUpNow}
                loading={opening}
                disabled={later.isPending}
                style={styles.button}
                testID="expenses-offer-now"
              />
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
                  <ActivityIndicator color={ink.ink2} testID="expenses-offer-saving" />
                ) : (
                  <Text style={[styles.laterWords, { color: ink.ink2 }]}>{OFFER_WORDS.later}</Text>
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
  root: { flex: 1, alignItems: "center", justifyContent: "center" },
  card: {
    gap: OFFER.gap,
    paddingTop: OFFER.padTop,
    paddingHorizontal: OFFER.pad,
    paddingBottom: OFFER.pad,
    borderRadius: DATE_POPUP.radius,
    borderCurve: "continuous",
  },
  title: { ...TEXT.headline, textAlign: "center" },
  line: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20, textAlign: "center" },
  buttons: { marginTop: OFFER.buttonsTop, gap: 4 },
  button: { minHeight: OFFER.button },
  later: { height: 44, marginBottom: -8, alignItems: "center", justifyContent: "center" },
  laterWords: { fontFamily: FONTS.medium, fontSize: 17, lineHeight: 22 },
});
