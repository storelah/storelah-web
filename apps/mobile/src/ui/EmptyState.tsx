// The one empty state (board v112 `esBox()` and `.es`, rounds 75b, 77 and 87): every empty list, day, table, search and
// sheet says it the same way. The art, Phosphor's Tray at its Thin weight in a 72 × 64 box standing on its bottom edge
// (no blob, no float, no halo), in systemGray3; one short title 12 under it (600 17/22, the page's ink). No explaining
// line (round 77) and nothing to fill in (round 88, founder: "the CTA for the empty placeholder should go because we
// want to encourage mic use not manual fill in"): the one action left is a search's Clear search, 16 under the title,
// the app's grey button (ui/Button.tsx `soft`, round 80). The art is decoration and never read out; the title is.
import { StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { Button } from "./Button";
import { Text } from "./Text";
import { EMPTY_STATE, FONTS, useSchemed } from "./tokens";

/**
 * The art every empty state draws, the same on every screen (round 87): Phosphor's Tray, Thin (MIT, phosphor-icons/core
 * `raw/thin/tray-thin.svg`; the licences screen lists Phosphor), its rounded square as a path. Outlines only, round ends
 * and joins, 8 wide on its 256 grid: 2 pt at 64.
 */
export const EMPTY_STATE_ART = {
  viewBox: "0 0 256 256",
  stroke: 8,
  paths: [
    "M48,40H208a8,8,0,0,1,8,8V208a8,8,0,0,1-8,8H48a8,8,0,0,1-8-8V48A8,8,0,0,1,48,40Z",
    "M40,160H76.69a8,8,0,0,1,5.65,2.34l19.32,19.32a8,8,0,0,0,5.65,2.34h41.38a8,8,0,0,0,5.65-2.34l19.32-19.32a8,8,0,0,1,5.65-2.34H216",
  ],
} as const;

/**
 * Where it sits (round 87, founder: "place them vertically balanced"): `block` in a card, a list or a sheet, 24 above and
 * below and 16 at the sides; `alone` on a page of its own (Notifications with nothing to show, an empty table on Data),
 * growing into the room its parent leaves it and standing in its middle; `timeline` in Notifications' card column,
 * left-aligned as the cards are, 4 above and below and none at the sides.
 */
export type EmptyStatePlace = "block" | "alone" | "timeline";

export type EmptyStateAction = {
  /** The button's words ("Clear search"): also what VoiceOver reads. */
  label: string;
  onPress: () => void;
};

export type EmptyStateProps = {
  /** One short line: "Nothing spent yet", "No matches for “taxi”". */
  title: string;
  /** A search's Clear search, the one action an empty state keeps. */
  action?: EmptyStateAction;
  place?: EmptyStatePlace;
  /** Its own; the title is `<testID>-title`, the art `<testID>-art` and the button `<testID>-action`. */
  testID?: string;
};

/** The sizes (`.es`, `.es-art`, `.es-t`, `.es-btn`: the soft Button, 20 in at its sides). */
export const EMPTY_STATE_SIZE = {
  art: { width: 72, height: 64 },
  titleGap: 12,
  actionGap: 16,
  action: { padX: 20 },
} as const;

export function EmptyState({ title, action, place = "block", testID = "empty-state" }: EmptyStateProps) {
  const look = useSchemed(EMPTY_STATE);
  return (
    <View style={[styles.box, PLACE[place]]} testID={testID}>
      <Svg
        width={EMPTY_STATE_SIZE.art.width}
        height={EMPTY_STATE_SIZE.art.height}
        viewBox={EMPTY_STATE_ART.viewBox}
        preserveAspectRatio="xMidYMax meet"
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        testID={`${testID}-art`}
      >
        {EMPTY_STATE_ART.paths.map((d) => (
          <Path
            key={d}
            d={d}
            fill="none"
            stroke={look.art}
            strokeWidth={EMPTY_STATE_ART.stroke}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </Svg>
      <Text
        style={[styles.title, place === "timeline" ? styles.titleStart : null, { color: look.title }]}
        testID={`${testID}-title`}
      >
        {title}
      </Text>
      {action ? (
        <Button
          label={action.label}
          verbatim
          variant="soft"
          onPress={action.onPress}
          style={styles.action}
          testID={`${testID}-action`}
        />
      ) : null}
    </View>
  );
}

const PLACE = StyleSheet.create({
  block: {},
  alone: { flexGrow: 1, justifyContent: "center" },
  timeline: { alignItems: "flex-start", paddingTop: 4, paddingBottom: 4, paddingHorizontal: 0 },
});

const styles = StyleSheet.create({
  box: { alignItems: "center", paddingVertical: 24, paddingHorizontal: 16 },
  title: {
    marginTop: EMPTY_STATE_SIZE.titleGap,
    fontFamily: FONTS.semibold,
    fontSize: 17,
    lineHeight: 22,
    letterSpacing: 0,
    textAlign: "center",
  },
  titleStart: { textAlign: "left" },
  // Never full width: as wide as its words (the soft Button: 44 high, RADII.md, growing with Dynamic Type).
  action: { marginTop: EMPTY_STATE_SIZE.actionGap, paddingHorizontal: EMPTY_STATE_SIZE.action.padX },
});
