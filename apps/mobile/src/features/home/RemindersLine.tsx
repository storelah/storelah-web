// Home's reminders line (the Templates board's round 64, doFirst `.dofirst.wv`): one sentence under the wordmark's row,
// "You have 6 new reminders today", the count in the page's ink at 600, underlined in the brand's blue (board v103,
// round 79: the link no longer sits in Expenses' blue right above its poster). The whole line is one button: it opens
// Notifications on Today, from its top, with no day picked. With none left it says "All caught up" in the quieter grey.
// While the items are read, two bars stand on its line.
//
// The count is ./up-next.ts useUpNext's: what Later and Done hid, and the apps "Show items from" leaves out, aren't in it.
import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";

import { REMINDERS_NONE, remindersWords } from "@storelah/shared/notify/up-next";

import { LINKS } from "@/lib/links";
import { useNotificationsDay } from "@/store/notifications-day";
import { haptic } from "@/ui/haptics";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, useShelfInk } from "@/ui/tokens";
import { Underline, underlineTop } from "@/ui/Underline";

/**
 * The line's words (`.shf-have`, `.shf-msg`): 22/28, 8 apart; the count's underline 2 thick, its top 4 under the
 * baseline (`.dofirst.wv .shf-msg-n` text-underline-offset 4px; ui/Underline.tsx `textBaseline`). The underline's top
 * is at the default text size: it moves down as Dynamic Type grows the words (`useTextScale`).
 */
const LINE = { size: 22, line: 28, gap: 8, underline: 2, underlineOffset: 4 };
export const REMINDERS_LINE = { ...LINE, underlineTop: underlineTop(LINE.size, LINE.line, LINE.underlineOffset) };

/** What VoiceOver reads for the line. */
export const remindersLabel = (n: number): string =>
  n > 0 ? `${remindersWords(n)} today, open Notifications` : `${REMINDERS_NONE}, open Notifications`;

/** The line. `count` is null while the items are read. */
export function RemindersLine({ count }: { count: number | null }) {
  const router = useRouter();
  const ink = useShelfInk();
  if (count === null)
    return (
      <View style={styles.line} testID="home-reminders-loading">
        <Skeleton width={90} height={22} radius={6} />
        <Skeleton width={230} height={22} radius={6} />
      </View>
    );
  const open = () => {
    haptic.selection();
    useNotificationsDay.getState().showToday();
    router.navigate(LINKS.notifications);
  };
  return (
    <PressableScale
      onPress={open}
      feedback="opacity"
      accessibilityRole="button"
      accessibilityLabel={remindersLabel(count)}
      style={styles.line}
      testID="home-reminders-line"
    >
      {count > 0 ? (
        <>
          <Text style={[styles.words, { color: ink.ink }]}>You have</Text>
          {/* The words grow with Dynamic Type (to Home's CapTextScale), their line height with them: so does the bar. */}
          <Underline
            fontSize={REMINDERS_LINE.size}
            lineHeight={REMINDERS_LINE.line}
            thickness={REMINDERS_LINE.underline}
            offset={REMINDERS_LINE.underlineOffset}
            color={COLORS.brand}
            testID="home-reminders-underline"
          >
            <Text style={[styles.words, styles.count, { color: ink.ink }]} tabular testID="home-reminders-count">
              {remindersWords(count)}
            </Text>
          </Underline>
          <Text style={[styles.words, { color: ink.ink }]}>today</Text>
        </>
      ) : (
        <Text style={[styles.words, { color: ink.ink2 }]} testID="home-reminders-count">
          {REMINDERS_NONE}
        </Text>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  // One baseline, wrapping as it needs; 28 high, its 44 pt target made up above and below (PressableScale).
  line: {
    alignSelf: "flex-start",
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: REMINDERS_LINE.gap,
    minHeight: REMINDERS_LINE.line,
  },
  words: {
    fontFamily: FONTS.regular,
    fontSize: REMINDERS_LINE.size,
    lineHeight: REMINDERS_LINE.line,
    letterSpacing: -0.44,
  },
  count: { fontFamily: FONTS.semibold },
});
