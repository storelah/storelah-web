// A reminder's card on Notifications' timeline (the board's v88 `.nrow.n61`, rounds 61 to 63): the soft grey, radius 16,
// 16 in, 4 between its lines, no border and no shadow; pressed, the second grey. Line 1 is the app's badge (its own
// colour, ui/AppBadge) with the right end ("Overdue", "8 pm", "RM 108") in ink2, or Medium in the late red when late,
// 8 over the title (board v110, round 81); line 2 the title; line 3 the to-do's note, only when it has one. Each line
// is one line, cut short with an ellipsis.
import { memo } from "react";
import { StyleSheet, View } from "react-native";

import { cardLabel, type ReminderCard as Card } from "@storelah/shared/notify/timeline";

import { AppBadge, APP_BADGE } from "@/ui/AppBadge";
import { PressableScale, type PressAction } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { FONTS, useShelfInk } from "@/ui/tokens";

/** The card (`.nrow.n61`): radius 16, 16 in, 4 between lines; line 1 at least the badge's 24 high, 8 over the title. */
export const CARD = { radius: 16, pad: 16, gap: 4, line1: APP_BADGE.height, under1: 8 };

export const ReminderCard = memo(function ReminderCard({
  card,
  today,
  onPress,
  actions,
}: {
  card: Card;
  today: string;
  onPress: (card: Card) => void;
  /** Later and Done, for VoiceOver's actions rotor. */
  actions?: readonly PressAction[];
}) {
  const ink = useShelfInk();
  return (
    <PressableScale
      onPress={() => onPress(card)}
      feedback="none"
      fill={{ rest: ink.surface, pressed: ink.surface2 }}
      accessibilityRole="button"
      accessibilityLabel={cardLabel(card, today)}
      actions={actions}
      style={styles.card}
      testID={`reminder-card-${card.key}`}
    >
      <View style={styles.line1} testID={`reminder-head-${card.key}`}>
        <AppBadge name={card.appName} templateSlug={card.templateSlug} />
        {card.right ? (
          <Text
            variant="meta"
            tabular
            numberOfLines={1}
            style={[styles.right, card.late ? { fontFamily: FONTS.medium, color: ink.lateInk } : { color: ink.ink2 }]}
            testID={`reminder-right-${card.key}`}
          >
            {card.right}
          </Text>
        ) : null}
      </View>
      <Text variant="body" numberOfLines={1} style={{ color: ink.ink }}>
        {card.title}
      </Text>
      {card.note ? (
        <Text variant="meta" numberOfLines={1} style={{ color: ink.ink3 }} testID={`reminder-note-${card.key}`}>
          {card.note}
        </Text>
      ) : null}
    </PressableScale>
  );
});

const styles = StyleSheet.create({
  card: { borderRadius: CARD.radius, borderCurve: "continuous", padding: CARD.pad, gap: CARD.gap },
  line1: {
    minHeight: CARD.line1,
    // The card's own 4 between lines makes the 8.
    marginBottom: CARD.under1 - CARD.gap,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  right: { flexShrink: 1, textAlign: "right" },
});
