// What the first open's guide points at (board v127 onbTarget): each thing a step lights wraps itself in a TourSpot under
// a name ("mic", "ai", Lunch's "row:<id>", the preview's "preview-voice", an Overview card's "card:<key>" …); Home's
// posters are already measured as bin targets (store/bin-targets.ts). The guide measures them in window coordinates
// while it points at them. Nothing subscribes to the registry.
import { useEffect, useRef, type ReactNode } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";

import { binTarget } from "@/store/bin-targets";
import type { WindowRect } from "@/ui/Menu";

type Spot = { ref: { current: View | null }; show?: () => void };
const spots = new Map<string, Spot>();
const touchers = new Set<(name: string) => void>();

/**
 * A view the guide can point at, as `name`: it draws its children as they are, measured only when asked. `show`
 * brings it into view (an Overview card scrolled under the bar); a touch on it is reported (onSpotTouched).
 */
export function TourSpot({
  name,
  show,
  style,
  children,
}: {
  name: string;
  show?: () => void;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const ref = useRef<View>(null);
  const showRef = useRef(show);
  useEffect(() => {
    showRef.current = show;
  });
  useEffect(() => {
    const spot: Spot = { ref, show: () => showRef.current?.() };
    spots.set(name, spot);
    return () => {
      if (spots.get(name) === spot) spots.delete(name);
    };
  }, [name]);
  return (
    <View ref={ref} collapsable={false} style={style} onTouchEnd={() => touchers.forEach((t) => t(name))}>
      {children}
    </View>
  );
}

/** Calls `fn` with a spot's name each time a touch on it ends (the connect cards' real action ends the guide). */
export function onSpotTouched(fn: (name: string) => void): () => void {
  touchers.add(fn);
  return () => {
    touchers.delete(fn);
  };
}

/** Brings spot `name` into view, when it can be (an Overview card). */
export const showSpot = (name: string): void => spots.get(name)?.show?.();

/** Whether spot `name` is drawn now. */
export const hasSpot = (name: string): boolean => spots.has(name);

const measured = (view: View | null): Promise<WindowRect | null> =>
  new Promise((resolve) => {
    if (!view) return resolve(null);
    view.measureInWindow((x, y, width, height) => resolve(width > 0 && height > 0 ? { x, y, width, height } : null));
  });

/** The box round every one of `names` shown now (a poster as `poster:<slug>`), or null when none is. */
export async function measureSpots(names: readonly string[]): Promise<WindowRect | null> {
  const rects = await Promise.all(
    names.map((name) => {
      if (!name.startsWith("poster:")) return measured(spots.get(name)?.ref.current ?? null);
      const target = binTarget(name.slice("poster:".length));
      target?.measure();
      return Promise.resolve(target?.kind === "poster" ? target.rect : null);
    }),
  );
  const shown = rects.filter((r): r is WindowRect => !!r);
  if (!shown.length) return null;
  const x = Math.min(...shown.map((r) => r.x));
  const y = Math.min(...shown.map((r) => r.y));
  const right = Math.max(...shown.map((r) => r.x + r.width));
  const bottom = Math.max(...shown.map((r) => r.y + r.height));
  return { x, y, width: right - x, height: bottom - y };
}
