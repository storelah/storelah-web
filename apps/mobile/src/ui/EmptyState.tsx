// The one empty state (board v103 `esBox()` and `.es`, rounds 75b and 77): every empty list, day, table, search and
// sheet says it the same way. The art, a 72 × 64 box standing on its bottom edge (no blob, no float, no halo) in the ink
// grey; one short title 12 under it (600 17/22, the page's ink); and at most one action 16 under that, a 44 pt button
// with an 18 pt "+" (none where it doesn't add, "Clear search"). No explaining line (round 77). The art is decoration
// and never read out; the title is.
// Round 80 (the founder, 1 Dec: "change the add to do to be the default grey button (i told you before but you didnt
// listen)"): the action is the app's grey button, the look the ‹ › arrows beside a calendar's title already have
// (monthHeader.tsx TitleArrow) and the board's Remind me (`.un-b.quiet`): the grey surface (`--surface`) with its words
// and "+" in the page's ink, the same in light and dark through the theme. No brand blue.
import { StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { Icon } from "./Icon";
import { PressableScale } from "./Pressable";
import { Text } from "./Text";
import { EMPTY_STATE, FONTS, RADII, useSchemed, useTheme, useThemedStyles, type ThemeLook } from "./tokens";

/** A one-colour picture: its view box and paths, each filled in the art grey at its own strength. */
export type EmptyArtwork = {
  /** Where it comes from and its licence (the licences screen lists it). */
  name: string;
  viewBox: string;
  paths: readonly { d: string; opacity?: number }[];
};

/** Phosphor's Tray, duotone (MIT): the board's art "A". */
const PHOSPHOR_TRAY: EmptyArtwork = {
  name: "Phosphor Icons, Tray (duotone), MIT",
  viewBox: "0 0 256 256",
  paths: [
    {
      d: "M216,48V160H179.31a8,8,0,0,0-5.66,2.34l-19.31,19.32a8,8,0,0,1-5.66,2.34H107.31a8,8,0,0,1-5.66-2.34L82.34,162.34A8,8,0,0,0,76.68,160H40V48a8,8,0,0,1,8-8H208A8,8,0,0,1,216,48Z",
      opacity: 0.2,
    },
    {
      d: "M208,32H48A16,16,0,0,0,32,48V208a16,16,0,0,0,16,16H208a16,16,0,0,0,16-16V48A16,16,0,0,0,208,32Zm0,16V152h-28.7A15.86,15.86,0,0,0,168,156.69L148.69,176H107.31L88,156.68A15.89,15.89,0,0,0,76.69,152H48V48Zm0,160H48V168H76.69L96,187.32A15.89,15.89,0,0,0,107.31,192h41.38A15.86,15.86,0,0,0,160,187.31L179.31,168H208v40Z",
    },
  ],
};

/**
 * The art every empty state draws. The founder is still choosing between the board's A to H (round 75b): A for now.
 * Changing it is this one line.
 */
export const EMPTY_STATE_ART: EmptyArtwork = PHOSPHOR_TRAY;

/**
 * Where it sits, which only changes its padding (24 above and below, 16 at the sides): `page` anywhere on a page;
 * `list` under a list's heading (Recently added), 20 above; `sheet` in a sheet's body, 12 above; `timeline` in
 * Notifications' card column, left-aligned as the cards are, 4 above, 8 below and none at the sides.
 */
export type EmptyStatePlace = "page" | "list" | "sheet" | "timeline";

export type EmptyStateAction = {
  /** The pill's words ("Add a spend", "Clear search"): also what VoiceOver reads. */
  label: string;
  onPress: () => void;
  /** The "+" before the words: on by default, off for an action that doesn't add ("Clear search"). */
  plus?: boolean;
};

export type EmptyStateProps = {
  /** One short line: "Nothing spent yet", "No matches for “taxi”". */
  title: string;
  /** At most one action. */
  action?: EmptyStateAction;
  place?: EmptyStatePlace;
  /** Its own; the title is `<testID>-title`, the art `<testID>-art` and the pill `<testID>-action`. */
  testID?: string;
};

/** The sizes (`.es`, `.es-art`, `.es-t`, `.es-btn`). */
export const EMPTY_STATE_SIZE = {
  art: { width: 72, height: 64 },
  titleGap: 12,
  actionGap: 16,
  action: { height: 44, padX: 20, padLeftWithPlus: 16, gap: 6, plus: 18 },
} as const;

export function EmptyState({ title, action, place = "page", testID = "empty-state" }: EmptyStateProps) {
  const look = useSchemed(EMPTY_STATE);
  const t = useTheme();
  const themed = useThemedStyles(makeThemed);
  const timeline = place === "timeline";
  const plus = action ? action.plus !== false : false;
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
        {EMPTY_STATE_ART.paths.map((p) => (
          <Path key={p.d} d={p.d} fill={look.art} opacity={p.opacity} />
        ))}
      </Svg>
      <Text
        style={[styles.title, timeline ? styles.titleStart : null, { color: look.title }]}
        testID={`${testID}-title`}
      >
        {title}
      </Text>
      {action ? (
        <PressableScale
          onPress={action.onPress}
          accessibilityRole="button"
          accessibilityLabel={action.label}
          style={[styles.action, themed.action, plus ? styles.actionWithPlus : null]}
          testID={`${testID}-action`}
        >
          {plus ? <Icon name="add" size={EMPTY_STATE_SIZE.action.plus} color={t.ink.ink} strokeWidth={2} /> : null}
          <Text style={[styles.actionWords, themed.actionWords]} numberOfLines={1}>
            {action.label}
          </Text>
        </PressableScale>
      ) : null}
    </View>
  );
}

const PLACE = StyleSheet.create({
  page: {},
  list: { paddingTop: 20 },
  sheet: { paddingTop: 12 },
  timeline: { alignItems: "flex-start", paddingTop: 4, paddingBottom: 8, paddingHorizontal: 0 },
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
  // Never full width: as wide as its words. Its height grows with Dynamic Type rather than cut the words.
  action: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: EMPTY_STATE_SIZE.action.gap,
    minHeight: EMPTY_STATE_SIZE.action.height,
    marginTop: EMPTY_STATE_SIZE.actionGap,
    paddingHorizontal: EMPTY_STATE_SIZE.action.padX,
    // the app's default button (ui/Button.tsx): RADII.md corners, not a pill (founder, 1 Dec: "the default grey button")
    borderRadius: RADII.md,
    borderCurve: "continuous",
  },
  actionWithPlus: { paddingLeft: EMPTY_STATE_SIZE.action.padLeftWithPlus },
  actionWords: { fontFamily: FONTS.medium, fontSize: 16, lineHeight: 22, letterSpacing: 0 },
});

// Colour only, one set per scheme (useThemedStyles): the grey button's fill and its words in the page's ink.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    action: { backgroundColor: t.ink.surface },
    actionWords: { color: t.ink.ink },
  });
