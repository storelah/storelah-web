// A small long-press menu that floats beside what was held (web ComponentMenu): an optional
// heading, then a column of actions, a destructive one in red. FloatingMenu draws it in the screen's Portal layer,
// not in a Modal, so the finger that opened it keeps its drag: moving on closes the menu and moves the thing instead.
// FloatingLayer is that layer for any menu of its own look (Home's Up next's "Remind me"). PickMenu is a form's
// pull-down of choices (R44 §2): Remind me's glass, its rows of 44, and a tick on each chosen one.
import { BlurView } from "expo-blur";
import { Fragment, useState, type ReactNode } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

import { label as platformLabel } from "./copy";
import { Icon, type IconName } from "./Icon";
import { QUICK_FADE_IN, QUICK_FADE_OUT } from "./motion";
import { Portal, usePortalFrame, type PortalFrame } from "./Portal";
import { PressableScale } from "./Pressable";
import { Text } from "./Text";
import { FONTS, MENU_SHADOW, RADII, SPACE, useTheme, useThemedStyles, useUpNextInk, type ThemeLook } from "./tokens";

export const MENU_WIDTH = 232;

/** A box in window coordinates (measureInWindow's, or a finger's point with no size). */
export type WindowRect = { x: number; y: number; width: number; height: number };

/**
 * Where a menu of `size` goes beside `anchor`, in the layer's coordinates: centred on the anchor (or, `align` "start",
 * from its left edge, as a pull-down button's menu opens; "end", to its right edge, as a form row's value opens one),
 * `gap` under it, or over it when there is not room under it
 * (above the layer's bottom inset) and there is more above; always inside the layer's edges and clear of `top` (the
 * status bar), `SPACE.md` in.
 */
export function placeMenu({
  anchor,
  frame,
  size,
  gap,
  top = 0,
  align = "center",
}: {
  anchor: WindowRect;
  frame: PortalFrame;
  size: { width: number; height: number };
  gap: number;
  top?: number;
  align?: MenuAlign;
}) {
  const x = anchor.x - frame.x;
  const y = anchor.y - frame.y;
  const from =
    align === "start" ? x : align === "end" ? x + anchor.width - size.width : x + anchor.width / 2 - size.width / 2;
  const left = Math.max(SPACE.md, Math.min(from, frame.width - size.width - SPACE.md));
  const minTop = Math.max(0, top - frame.y) + SPACE.md;
  const maxTop = frame.height - frame.bottomInset - SPACE.md - size.height;
  const below = y + anchor.height + gap;
  const above = y - gap - size.height;
  const roomBelow = maxTop - below;
  const roomAbove = above - minTop;
  const placed = roomBelow >= 0 || roomBelow >= roomAbove ? below : above;
  return { left, top: Math.max(minTop, Math.min(placed, maxTop)) };
}

/** How a menu lines up with what opened it: centred on it, from its left edge, or to its right edge. */
export type MenuAlign = "center" | "start" | "end";

export type MenuItem = {
  /** Written in title case; shown in sentence case on Android (ui/copy.ts). */
  label: string;
  icon: IconName;
  onPress: () => void;
  destructive?: boolean;
  disabled?: boolean;
  testID?: string;
};

type MenuProps = {
  /** What the menu is about, for VoiceOver ("Gym Log options"). */
  label: string;
  title?: string;
  subtitle?: string;
  items: MenuItem[];
  style?: StyleProp<ViewStyle>;
  /** VoiceOver's escape gesture (a two-finger scrub): the menu holds VoiceOver's focus until it closes. */
  onDismiss?: () => void;
  testID?: string;
};

export function Menu({ label, title, subtitle, items, style, onDismiss, testID }: MenuProps) {
  const themed = useThemedStyles(makeThemed);
  return (
    <Animated.View
      entering={QUICK_FADE_IN}
      exiting={QUICK_FADE_OUT}
      accessibilityRole="menu"
      accessibilityLabel={label}
      accessibilityViewIsModal
      onAccessibilityEscape={onDismiss}
      testID={testID}
      style={[styles.menu, themed.menu, style]}
    >
      {title ? (
        <View style={styles.head}>
          <Text variant="label" numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text variant="caption" tone="ink3" numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      ) : null}
      {items.map((item, i) => {
        const tone = item.disabled ? "ink3" : item.destructive ? "bad" : "ink";
        const text = platformLabel(item.label);
        return (
          <View key={item.label}>
            {i > 0 || title ? <View style={[styles.divider, themed.divider]} /> : null}
            <PressableScale
              onPress={item.onPress}
              disabled={item.disabled}
              feedback="opacity"
              accessibilityRole="menuitem"
              accessibilityLabel={text}
              testID={item.testID}
              style={styles.row}
            >
              <Text tone={tone} style={styles.rowLabel} numberOfLines={1}>
                {text}
              </Text>
              <Icon name={item.icon} size={18} tone={tone} strokeWidth={1.8} />
            </PressableScale>
          </View>
        );
      })}
    </Animated.View>
  );
}

/**
 * A Menu floating in the screen's Portal layer beside `anchor`, over a clear backdrop that closes it when a finger
 * touches anywhere else (web: any pointer down outside). It stays hidden until the layer, and the menu itself, have
 * been measured, so it never shows in a wrong place first.
 */
export function FloatingMenu({ anchor, gap, onClose, backdropTestID, ...menu }: FloatingMenuProps) {
  return (
    <FloatingLayer anchor={anchor} gap={gap} onClose={onClose} backdropTestID={backdropTestID}>
      <Menu {...menu} onDismiss={onClose} />
    </FloatingLayer>
  );
}

type FloatingMenuProps = Omit<MenuProps, "style" | "onDismiss"> & Omit<FloatingLayerProps, "children" | "align">;

type FloatingLayerProps = {
  /** Where the menu opens beside, in window coordinates; null until measured. */
  anchor: WindowRect | null;
  gap?: number;
  align?: MenuAlign;
  onClose: () => void;
  backdropTestID?: string;
  /** The menu itself, which says it's a menu to VoiceOver, holds its focus and closes on its escape gesture. */
  children: ReactNode;
};

/**
 * Any menu floating in the screen's Portal layer beside `anchor` (placeMenu), over a clear backdrop that closes it when
 * a finger touches anywhere else; hidden until the layer and the menu have been measured.
 */
export function FloatingLayer(props: FloatingLayerProps) {
  // The layer's frame is only known inside the layer (usePortalFrame), so everything that places the menu is drawn
  // there, not here beside the card that opened it.
  return (
    <Portal>
      <FloatingLayerInPortal {...props} />
    </Portal>
  );
}

function FloatingLayerInPortal({
  anchor,
  gap = SPACE.sm,
  align,
  onClose,
  backdropTestID,
  children,
}: FloatingLayerProps) {
  const frame = usePortalFrame();
  const { top } = useSafeAreaInsets();
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width !== size?.width || height !== size?.height) setSize({ width, height });
  };
  const place = anchor && frame && size ? placeMenu({ anchor, frame, size, gap, top, align }) : null;
  return (
    <>
      {/* For fingers: VoiceOver stays in the menu and leaves it with its escape gesture (Menu's onDismiss). */}
      <Pressable
        accessible={false}
        importantForAccessibility="no"
        onPressIn={onClose}
        testID={backdropTestID}
        style={StyleSheet.absoluteFill}
      />
      <View onLayout={onLayout} style={[styles.floating, place ?? styles.unplaced]}>
        {/* Mounted again once placed: a layout animation started on the hidden, unplaced menu keeps drawing it at
            the layer's corner after the wrapper moves, so the fade in starts only where the menu belongs. */}
        <Fragment key={place ? "placed" : "measuring"}>{children}</Fragment>
      </View>
    </>
  );
}

/** A pull-down's width, as Remind me's (`poc.html` `.rm-menu`). */
export const PICK_MENU_WIDTH = 200;
/** The most rows a pull-down shows before it scrolls. */
const PICK_ROWS = 7;
const PICK_ROW = 44;
const PICK_PAD = 6;

export type PickOption = { value: string; label: string };

/** A chosen option's tick (`poc.html` `I.tick`). */
function PickTick({ color }: { color: string }) {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.6} strokeLinecap="round">
      <Path d="M5 12.5 10 17 19 7" strokeLinejoin="round" />
    </Svg>
  );
}

/**
 * A form's pull-down of choices, under the row that opened it and to its right edge (HIG pull-down buttons), in Remind
 * me's glass (`board-v60` `.dd-menu`): rows of 44, a blue tick at the end of each chosen one. A pick closes it, unless `multiple`, where each tap ticks or
 * unticks and the backdrop closes it.
 */
export function PickMenu({
  anchor,
  label,
  options,
  chosen,
  multiple = false,
  onPick,
  onClose,
  testID,
}: {
  anchor: WindowRect | null;
  /** What it picks, for VoiceOver ("Category"). */
  label: string;
  options: readonly PickOption[];
  chosen: readonly string[];
  multiple?: boolean;
  onPick: (value: string) => void;
  onClose: () => void;
  testID: string;
}) {
  const ink = useUpNextInk();
  const theme = useTheme();
  const tall = options.length > PICK_ROWS;
  const rows = options.map(({ value: key, label: word }) => {
    const on = chosen.includes(key);
    return (
      <Pressable
        key={key}
        onPress={() => {
          onPick(key);
          if (!multiple) onClose();
        }}
        accessibilityRole="menuitem"
        accessibilityLabel={word}
        accessibilityState={{ checked: on }}
        style={({ pressed }) => [styles.pickRow, pressed ? { backgroundColor: ink.button } : null]}
        testID={`${testID}-${key}`}
      >
        <Text style={[styles.pickWords, { color: ink.ink }]} numberOfLines={1}>
          {word}
        </Text>
        <View style={styles.pickTick}>{on ? <PickTick color={theme.brandInk} /> : null}</View>
      </Pressable>
    );
  });
  return (
    <FloatingLayer anchor={anchor} align="end" onClose={onClose} backdropTestID={`${testID}-backdrop`}>
      <Animated.View
        entering={QUICK_FADE_IN}
        accessibilityRole="menu"
        accessibilityLabel={label}
        accessibilityViewIsModal
        onAccessibilityEscape={onClose}
        style={[styles.pick, { boxShadow: ink.menuShadow }]}
        testID={testID}
      >
        <BlurView intensity={30} tint={theme.dark ? "dark" : "light"} style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: ink.menu }]} />
        {tall ? (
          <ScrollView style={{ maxHeight: PICK_ROWS * PICK_ROW + PICK_ROW / 2 }} bounces={false}>
            {rows}
          </ScrollView>
        ) : (
          rows
        )}
      </Animated.View>
    </FloatingLayer>
  );
}

const styles = StyleSheet.create({
  floating: { position: "absolute" },
  unplaced: { left: 0, top: 0, opacity: 0 },
  menu: {
    width: MENU_WIDTH,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
    boxShadow: MENU_SHADOW,
  },
  head: { paddingHorizontal: SPACE.md, paddingTop: SPACE.sm + SPACE.xs, paddingBottom: SPACE.sm, gap: 2 },
  divider: { height: StyleSheet.hairlineWidth },
  row: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
    paddingHorizontal: SPACE.md,
  },
  rowLabel: { flexShrink: 1 },
  // `.rm-menu`, `.dd-menu`: 200 wide at least, 6 in, 18 round; its rows 44 high, 12 round, the tick 16 past the words.
  pick: {
    minWidth: PICK_MENU_WIDTH,
    maxWidth: 280,
    padding: PICK_PAD,
    borderRadius: 18,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  pickRow: {
    height: PICK_ROW,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderCurve: "continuous",
  },
  pickTick: { width: 16, alignItems: "center" },
  pickWords: { flexShrink: 1, fontFamily: FONTS.regular, fontSize: 17, lineHeight: 22 },
});

// The menu's card in the app's scheme: the page's white with its hairline in light; in dark the raised surface
// (`--surface`, a card on #121214), so it stands off the page it floats over.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    menu: { backgroundColor: t.dark ? t.ink.surface : t.ink.bg, borderColor: t.ink.line },
    divider: { backgroundColor: t.ink.line },
  });
