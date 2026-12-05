// What the first-open tour points at (round 93): each thing a beat spotlights wraps itself in a TourSpot under a name
// ("mic", "ai", an example row's "row:<id>"); Home's posters are already measured as bin targets (store/bin-targets.ts).
// The tour measures them in window coordinates while it points at them. Nothing subscribes to the registry.
import { useEffect, useRef, type ReactNode } from "react";
import { View } from "react-native";

import { binTarget } from "@/store/bin-targets";
import type { WindowRect } from "@/ui/Menu";

const spots = new Map<string, { current: View | null }>();

/** A view the tour can point at, as `name`: it draws its children as they are, measured only when asked. */
export function TourSpot({ name, children }: { name: string; children: ReactNode }) {
  const ref = useRef<View>(null);
  useEffect(() => {
    spots.set(name, ref);
    return () => {
      if (spots.get(name) === ref) spots.delete(name);
    };
  }, [name]);
  return (
    <View ref={ref} collapsable={false}>
      {children}
    </View>
  );
}

const measured = (view: View | null): Promise<WindowRect | null> =>
  new Promise((resolve) => {
    if (!view) return resolve(null);
    view.measureInWindow((x, y, width, height) => resolve(width > 0 && height > 0 ? { x, y, width, height } : null));
  });

/** The box round every one of `names` shown now (a poster as `poster:<slug>`), or null when none is. */
export async function measureSpots(names: readonly string[]): Promise<WindowRect | null> {
  const rects = await Promise.all(
    names.map((name) => {
      if (!name.startsWith("poster:")) return measured(spots.get(name)?.current ?? null);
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
