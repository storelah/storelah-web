// A layer over the whole screen for what must float above everything on it (the long-press menus): a screen wraps its
// content in a PortalScope, and a Portal anywhere under it draws its children in the scope's layer instead of in place.
//
// Why not in place: a menu drawn inside the card or tile that opened it sits outside that view's bounds, under the
// screen's later siblings, and Android hit-tests children outside their parent only as far as overflow insets reach.
// Why not a Modal: the finger that held the card still owns its drag, and a Modal's new window would take the touch.
// The layer is a sibling after the screen's content (no wrapper view, so a ScrollView stays the screen's first view and
// its large title still collapses), and it reports its own place in the window so what floats there can be placed
// next to a view measured with measureInWindow.
import {
  createContext,
  Fragment,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { StyleSheet, View } from "react-native";

/** The layer's box in window coordinates, and how much of its bottom the screen's own chrome covers. */
export type PortalFrame = { x: number; y: number; width: number; height: number; bottomInset: number };

type Snapshot = { nodes: ReadonlyMap<string, ReactNode>; frame: PortalFrame | null };

function createPortalStore() {
  let snapshot: Snapshot = { nodes: new Map(), frame: null };
  const listeners = new Set<() => void>();
  const emit = (next: Snapshot) => {
    snapshot = next;
    listeners.forEach((l) => l());
  };
  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    get: () => snapshot,
    mount: (key: string, node: ReactNode) => emit({ ...snapshot, nodes: new Map(snapshot.nodes).set(key, node) }),
    unmount: (key: string) => {
      if (!snapshot.nodes.has(key)) return;
      const nodes = new Map(snapshot.nodes);
      nodes.delete(key);
      emit({ ...snapshot, nodes });
    },
    setFrame: (frame: PortalFrame) => {
      const was = snapshot.frame;
      if (
        was &&
        was.x === frame.x &&
        was.y === frame.y &&
        was.width === frame.width &&
        was.height === frame.height &&
        was.bottomInset === frame.bottomInset
      )
        return;
      emit({ ...snapshot, frame });
    },
  };
}

type PortalStore = ReturnType<typeof createPortalStore>;

const PortalContext = createContext<PortalStore | null>(null);
const FrameContext = createContext<PortalFrame | null>(null);

/**
 * The screen's floating layer. `bottomInset` is the height of what covers the screen's bottom edge (the tab bar, the
 * trash bar), so a menu stays above it.
 */
export function PortalScope({ bottomInset = 0, children }: { bottomInset?: number; children: ReactNode }) {
  const [store] = useState(createPortalStore);
  return (
    <PortalContext.Provider value={store}>
      {children}
      <PortalHost store={store} bottomInset={bottomInset} />
    </PortalContext.Provider>
  );
}

function PortalHost({ store, bottomInset }: { store: PortalStore; bottomInset: number }) {
  const { nodes, frame } = useSyncExternalStore(store.subscribe, store.get);
  const host = useRef<View>(null);
  const measure = () =>
    host.current?.measureInWindow((x, y, width, height) => {
      if (width) store.setFrame({ x, y, width, height, bottomInset });
    });
  // A new inset (edit mode's trash bar in place of the tab bar) moves the limit without moving the layer.
  useLayoutEffect(() => {
    if (frame && frame.bottomInset !== bottomInset) store.setFrame({ ...frame, bottomInset });
  }, [frame, bottomInset, store]);
  const open = nodes.size > 0;
  return (
    <View
      ref={host}
      collapsable={false}
      onLayout={measure}
      pointerEvents="box-none"
      // While something floats here, VoiceOver keeps to it (the screen under it is behind the menu's backdrop).
      accessibilityViewIsModal={open}
      style={StyleSheet.absoluteFill}
      testID="portal-host"
    >
      <FrameContext.Provider value={frame}>
        {[...nodes].map(([key, node]) => (
          <Fragment key={key}>{node}</Fragment>
        ))}
      </FrameContext.Provider>
    </View>
  );
}

/** Draws its children in the nearest PortalScope's layer, for as long as it is mounted. */
export function Portal({ children }: { children: ReactNode }) {
  const store = useContext(PortalContext);
  if (!store) throw new Error("Portal needs a PortalScope around the screen.");
  const key = useId();
  // Every render hands the layer the latest children; leaving takes them away.
  useLayoutEffect(() => store.mount(key, children));
  useLayoutEffect(() => () => store.unmount(key), [store, key]);
  return null;
}

/** The layer's box (inside a Portal's children), or null until it has been measured. */
export function usePortalFrame(): PortalFrame | null {
  return useContext(FrameContext);
}
