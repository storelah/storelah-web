// A small long-press menu that floats beside what was held (web ComponentMenu): an optional
// heading, then a column of actions, a destructive one in red. FloatingMenu draws it in the screen's Portal layer,
// not in a Modal, so the finger that opened it keeps its drag: moving on closes the menu and moves the thing instead.
// FloatingLayer is that layer for any menu of its own look (Home's Up next's "Remind me").
import { Fragment, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { label as platformLabel } from "./copy";
import { Icon, type IconName } from "./Icon";
import { QUICK_FADE_IN, QUICK_FADE_OUT } from "./motion";
import { Portal, usePortalFrame, type PortalFrame } from "./Portal";
import { PressableScale } from "./Pressable";
import { Text } from "./Text";
import { COLORS, MENU_SHADOW, RADII, SPACE } from "./tokens";

export const MENU_WIDTH = 232;

/** A box in window coordinates (measureInWindow's, or a finger's point with no size). */
export type WindowRect = { x: number; y: number; width: number; height: number };

/**
 * Where a menu of `size` goes beside `anchor`, in the layer's coordinates: centred on the anchor (or, `align` "start",
 * from its left edge, as a pull-down button's menu opens), `gap` under it, or over it when there is not room under it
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
  const from = align === "start" ? x : x + anchor.width / 2 - size.width / 2;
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

/** How a menu lines up with what opened it: centred on it, or from its left edge. */
export type MenuAlign = "center" | "start";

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
  return (
    <Animated.View
      entering={QUICK_FADE_IN}
      exiting={QUICK_FADE_OUT}
      accessibilityRole="menu"
      accessibilityLabel={label}
      accessibilityViewIsModal
      onAccessibilityEscape={onDismiss}
      testID={testID}
      style={[styles.menu, style]}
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
            {i > 0 || title ? <View style={styles.divider} /> : null}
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

const styles = StyleSheet.create({
  floating: { position: "absolute" },
  unplaced: { left: 0, top: 0, opacity: 0 },
  menu: {
    width: MENU_WIDTH,
    backgroundColor: COLORS.bg,
    borderColor: COLORS.line,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
    boxShadow: MENU_SHADOW,
  },
  head: { paddingHorizontal: SPACE.md, paddingTop: SPACE.sm + SPACE.xs, paddingBottom: SPACE.sm, gap: 2 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: COLORS.line },
  row: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.sm,
    paddingHorizontal: SPACE.md,
  },
  rowLabel: { flexShrink: 1 },
});
