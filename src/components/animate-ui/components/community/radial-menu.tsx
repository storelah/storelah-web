'use client';

/**
 * Animate UI Radial Menu (https://animate-ui.com/docs/components/community/radial-menu), installed from its registry.
 *
 * Local additions — all optional and backward compatible (without them it is the published right-click menu):
 *  - `open` + `onOpenChange`: controlled open state (uncontrolled as published when `open` is omitted).
 *  - `anchor`: what the menu centres on when opened programmatically (an Element, a ref, or a virtual element with
 *    getBoundingClientRect). Passed to ContextMenu.Positioner, which otherwise uses the right-click point.
 *  - `trigger`: false renders no right-click area at all (the menu is only opened through `open`); default true.
 *  - `activeId`: the id of an item to mark as suggested (stronger wedge and outer-ring segment), separate from the
 *    hover / keyboard highlight.
 *  - `center`: content drawn inside the centre circle (HTML, sized to the circle, not interactive).
 *  - `palette`: "neutral" (default, the published neutral-* colours with OS dark mode) or "tokens" (the app's
 *    bg / surface / line / ink / data tokens, so it follows the app's own theme).
 *  - `onInteract`: called when the person starts choosing (pointer over a wedge, or any key inside the menu).
 *  - `label`: accessible name of the menu popup.
 *  - `positionerClassName`: extra classes on the positioner (e.g. a z-index above fixed app chrome).
 *  - `activeIds`: several items highlighted at once (a filled outer-ring segment and wedge, and a gentle pulse unless
 *    `pulse` is false or the person prefers reduced motion). `activeId` keeps working alongside it.
 *  - `pulse`: false holds the `activeIds` highlight steady (default true).
 *  - `interactive`: false makes it a read-only status display: no context menu at all (no focus trap, no modal
 *    scroll lock, no hover, selection or `onSelect`; items are not focusable), pointer-events off so it never blocks
 *    the page, and the whole ring is a polite live region (role="status") naming the active items. Open by default
 *    (`open` still controls it, with an enter/exit animation). With an `anchor` it is portalled to the body and kept
 *    centred on the anchor's box (followed every animation frame while open); without one it renders in place.
 *  - item `sublabel`: extra words for an item (its tooltip, and what screen readers hear after the label).
 */

import * as React from 'react';
import { createPortal } from 'react-dom';
import { LucideIcon } from 'lucide-react';
import {
  motion,
  AnimatePresence,
  useReducedMotion,
  type Transition,
} from 'motion/react';
import { ContextMenu } from '@base-ui-components/react/context-menu';
import { cn } from '@/lib/utils';

type RadialMenuAnchor = React.ComponentProps<
  typeof ContextMenu.Positioner
>['anchor'];

type RadialMenuProps = {
  children?: React.ReactNode;
  menuItems: MenuItem[];
  size?: number;
  iconSize?: number;
  bandWidth?: number;
  innerGap?: number;
  outerGap?: number;
  outerRingWidth?: number;
  onSelect?: (item: MenuItem) => void;
  // Local additions (see the comment at the top).
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  anchor?: RadialMenuAnchor;
  trigger?: boolean;
  activeId?: number | null;
  center?: React.ReactNode;
  palette?: 'neutral' | 'tokens';
  onInteract?: () => void;
  label?: string;
  positionerClassName?: string;
  activeIds?: readonly number[];
  pulse?: boolean;
  interactive?: boolean;
};

type MenuItem = {
  id: number;
  label: string;
  icon: LucideIcon;
  sublabel?: string;
};

type Point = { x: number; y: number };

const menuTransition: Transition = {
  type: 'spring',
  stiffness: 420,
  damping: 32,
  mass: 1,
};

const wedgeTransition: Transition = {
  duration: 0.05,
  ease: 'easeOut',
};

const FULL_CIRCLE = 360;
const START_ANGLE = -90;

/** Fill / stroke / text classes per palette: highlighted, resting, suggested, and live (`activeIds`). */
const PALETTES = {
  neutral: {
    ringActive: 'fill-neutral-200 dark:fill-neutral-700',
    ringIdle: 'fill-neutral-100 dark:fill-neutral-800',
    ringSuggested: 'fill-neutral-900 dark:fill-neutral-50',
    wedgeStroke: 'stroke-neutral-300 dark:stroke-neutral-600 stroke-1',
    wedgeActive: 'fill-neutral-200 dark:fill-neutral-700',
    wedgeIdle: 'fill-neutral-100 dark:fill-neutral-800',
    iconIdle: 'text-neutral-600 dark:text-neutral-400',
    iconActive: 'text-neutral-900 dark:text-neutral-50',
    center:
      'fill-neutral-100 dark:fill-neutral-950 stroke-1 opacity-50 stroke-neutral-400 dark:stroke-neutral-600',
    dot: 'fill-none stroke-neutral-400 dark:stroke-neutral-600',
    popup: '',
    wedgeLive: 'fill-neutral-300 dark:fill-neutral-600',
    iconLive: 'text-neutral-950 dark:text-white',
  },
  tokens: {
    ringActive: 'fill-surface-2',
    ringIdle: 'fill-surface',
    ringSuggested: 'fill-data',
    wedgeStroke: 'stroke-line stroke-1',
    wedgeActive: 'fill-surface-2',
    wedgeIdle: 'fill-bg',
    iconIdle: 'text-ink-2',
    iconActive: 'text-ink',
    center: 'fill-bg stroke-1 stroke-line',
    dot: 'fill-none stroke-line-strong',
    popup: 'bg-bg',
    wedgeLive: 'fill-data/15',
    iconLive: 'text-data',
  },
} as const;

function degToRad(deg: number) {
  return (deg * Math.PI) / 180;
}

function polarToCartesian(radius: number, angleDeg: number): Point {
  const rad = degToRad(angleDeg);
  return {
    x: Math.cos(rad) * radius,
    y: Math.sin(rad) * radius,
  };
}

function slicePath(
  index: number,
  total: number,
  wedgeRadius: number,
  innerRadius: number,
) {
  if (total <= 0) return '';

  // single item → full donut ring
  if (total === 1) {
    return `
      M ${wedgeRadius} 0
      A ${wedgeRadius} ${wedgeRadius} 0 1 1 ${-wedgeRadius} 0
      A ${wedgeRadius} ${wedgeRadius} 0 1 1 ${wedgeRadius} 0
      M ${innerRadius} 0
      A ${innerRadius} ${innerRadius} 0 1 0 ${-innerRadius} 0
      A ${innerRadius} ${innerRadius} 0 1 0 ${innerRadius} 0
    `;
  }

  const anglePerSlice = FULL_CIRCLE / total;
  const midDeg = START_ANGLE + anglePerSlice * index;
  const halfSlice = anglePerSlice / 2;

  const startDeg = midDeg - halfSlice;
  const endDeg = midDeg + halfSlice;

  const outerStart = polarToCartesian(wedgeRadius, startDeg);
  const outerEnd = polarToCartesian(wedgeRadius, endDeg);
  const innerStart = polarToCartesian(innerRadius, startDeg);
  const innerEnd = polarToCartesian(innerRadius, endDeg);

  const largeArcFlag = anglePerSlice > 180 ? 1 : 0;

  return `
    M ${outerStart.x} ${outerStart.y}
    A ${wedgeRadius} ${wedgeRadius} 0 ${largeArcFlag} 1 ${outerEnd.x} ${outerEnd.y}
    L ${innerEnd.x} ${innerEnd.y}
    A ${innerRadius} ${innerRadius} 0 ${largeArcFlag} 0 ${innerStart.x} ${innerStart.y}
    Z
  `;
}

function RadialMenu({
  children,
  menuItems,
  size = 240,
  iconSize = 18,
  bandWidth = 50,
  innerGap = 8,
  outerGap = 8,
  outerRingWidth = 12,
  onSelect,
  open: openProp,
  onOpenChange,
  anchor,
  trigger = true,
  activeId = null,
  center,
  palette = 'neutral',
  onInteract,
  label,
  positionerClassName,
  activeIds,
  pulse = true,
  interactive = true,
}: RadialMenuProps) {
  const radius = size / 2;
  const colors = PALETTES[palette];
  const reduce = useReducedMotion();

  const outerRingOuterRadius = radius;
  const outerRingInnerRadius = outerRingOuterRadius - outerRingWidth;

  const wedgeOuterRadius = outerRingInnerRadius - outerGap;
  const wedgeInnerRadius = wedgeOuterRadius - bandWidth;

  const iconRingRadius = (wedgeOuterRadius + wedgeInnerRadius) / 2;

  const centerRadius = Math.max(wedgeInnerRadius - innerGap, 0);

  const slice = 360 / menuItems.length;

  const itemRefs = React.useRef<(HTMLElement | null)[]>([]);
  const [activeIndex, setActiveIndex] = React.useState<number | null>(null);
  const [openState, setOpenState] = React.useState<boolean>(false);
  const controlled = openProp !== undefined;
  // A read-only ring is open unless told otherwise.
  const open = controlled ? openProp : interactive ? openState : true;
  const live = new Set(activeIds ?? []);
  const pulsing = pulse && !reduce;

  const resetActive = () => setActiveIndex(null);

  const handleOpenChange = (isOpen: boolean) => {
    if (!controlled) setOpenState(isOpen);
    if (!isOpen) resetActive();
    onOpenChange?.(isOpen);
  };

  /** The wedges and the centre, shared by the menu and the read-only ring; `icon` renders each item's icon box. */
  const ring = (
    icon: (item: MenuItem, index: number, lit: boolean) => React.ReactNode,
  ) => (
    <>
      <svg
        className="absolute inset-0 size-full"
        viewBox={`${-radius} ${-radius} ${radius * 2} ${radius * 2}`}
        aria-hidden={interactive ? undefined : true}
      >
        {menuItems.map((item, index) => {
          const midDeg = START_ANGLE + slice * index;
          const { x: iconX, y: iconY } = polarToCartesian(
            iconRingRadius,
            midDeg,
          );
          const ICON_BOX = iconSize * 2;
          const isActive = interactive && activeIndex === index;
          const isSuggested = activeId === item.id;
          const isLive = live.has(item.id);
          const lit = isActive || isSuggested || isLive;

          return (
            <g
              key={item.id}
              className={interactive ? 'cursor-pointer' : undefined}
              data-suggested={isSuggested || undefined}
              data-active={isLive || undefined}
              onClick={
                interactive
                  ? () => itemRefs.current[index]?.click()
                  : undefined
              }
              onMouseEnter={
                interactive
                  ? () => {
                      setActiveIndex(index);
                      itemRefs.current[index]?.focus();
                      onInteract?.();
                    }
                  : undefined
              }
            >
              <motion.path
                d={slicePath(
                  index,
                  menuItems.length,
                  outerRingOuterRadius,
                  outerRingInnerRadius,
                )}
                className={cn(
                  isSuggested || isLive
                    ? colors.ringSuggested
                    : isActive
                      ? colors.ringActive
                      : colors.ringIdle,
                )}
                initial={false}
                animate={
                  isLive && pulsing
                    ? { opacity: [1, 0.45, 1] }
                    : { opacity: 1 }
                }
                transition={
                  isLive && pulsing
                    ? { duration: 1.4, repeat: Infinity, ease: 'easeInOut' }
                    : wedgeTransition
                }
              />
              <motion.path
                d={slicePath(
                  index,
                  menuItems.length,
                  wedgeOuterRadius,
                  wedgeInnerRadius,
                )}
                className={cn(
                  colors.wedgeStroke,
                  isLive
                    ? colors.wedgeLive
                    : isActive || isSuggested
                      ? colors.wedgeActive
                      : colors.wedgeIdle,
                )}
                initial={false}
                transition={wedgeTransition}
              />

              <foreignObject
                x={iconX - ICON_BOX / 2}
                y={iconY - ICON_BOX / 2}
                width={ICON_BOX}
                height={ICON_BOX}
              >
                {icon(item, index, lit)}
              </foreignObject>
            </g>
          );
        })}

        <circle cx={0} cy={0} r={centerRadius} className={colors.center} />
        {!center && <circle cx={0} cy={0} r={3} className={colors.dot} />}
      </svg>
      {center && (
        <div
          className="pointer-events-none absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center"
          style={{ width: centerRadius * 2, height: centerRadius * 2 }}
        >
          {center}
        </div>
      )}
    </>
  );

  if (!interactive) {
    const named = menuItems.filter(
      (item) => live.has(item.id) || item.id === activeId,
    );
    const body = (
      <motion.div
        role="status"
        aria-live="polite"
        aria-label={label}
        style={{ width: size, height: size }}
        className={cn(
          'pointer-events-none relative rounded-full overflow-hidden shadow-xl',
          colors.popup,
        )}
        initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.5 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.5 }}
        transition={reduce ? { duration: 0.15 } : menuTransition}
      >
        {ring((item, _index, lit) => {
          const Icon = item.icon;
          return (
            <span
              title={item.sublabel ?? item.label}
              className={cn(
                'size-full flex items-center justify-center rounded-full',
                live.has(item.id)
                  ? colors.iconLive
                  : lit
                    ? colors.iconActive
                    : colors.iconIdle,
              )}
            >
              <Icon style={{ height: iconSize, width: iconSize }} />
            </span>
          );
        })}
        <span className="sr-only">
          {named.length
            ? named
                .map((item) =>
                  item.sublabel ? `${item.label}: ${item.sublabel}` : item.label,
                )
                .join(', ')
            : null}
        </span>
      </motion.div>
    );
    return (
      <AnimatePresence>
        {open &&
          (anchor ? (
            <AnchoredLayer
              key="ring"
              anchor={anchor}
              size={size}
              className={positionerClassName}
            >
              {body}
            </AnchoredLayer>
          ) : (
            <motion.div
              key="ring"
              className={cn('pointer-events-none', positionerClassName)}
            >
              {body}
            </motion.div>
          ))}
      </AnimatePresence>
    );
  }

  return (
    <ContextMenu.Root open={open} onOpenChange={handleOpenChange}>
      {trigger && (
        <ContextMenu.Trigger
          render={(triggerProps) => {
            return (
              <div
                {...triggerProps}
                className={cn(
                  'select-none outline-none',
                  triggerProps.className,
                )}
              >
                {children ? (
                  children
                ) : (
                  <div className="size-80 flex justify-center items-center border-2 border-dashed rounded-lg">
                    Right-click here.
                  </div>
                )}
              </div>
            );
          }}
        />
      )}

      <AnimatePresence>
        {open && (
          <ContextMenu.Portal keepMounted>
            <ContextMenu.Positioner
              anchor={anchor}
              align="center"
              sideOffset={({ positioner }) => -positioner.height / 2}
              className={cn('outline-none', positionerClassName)}
            >
              <ContextMenu.Popup
                aria-label={label}
                onKeyDown={() => onInteract?.()}
                style={{ width: size, height: size }}
                className={cn(
                  'relative rounded-full overflow-hidden shadow-xl outline-none',
                  colors.popup,
                )}
                render={
                  <motion.div
                    className="absolute inset-0"
                    initial={{ opacity: 0, scale: 0.5 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.5 }}
                    transition={menuTransition}
                  />
                }
              >
                {ring((item, index, lit) => {
                  const Icon = item.icon;
                  const isSuggested = activeId === item.id;
                  return (
                    <ContextMenu.Item
                      ref={(el) => {
                        itemRefs.current[index] = el as HTMLElement | null;
                      }}
                      onFocus={() => setActiveIndex(index)}
                      onClick={() => {
                        onSelect?.(item);
                      }}
                      aria-label={
                        isSuggested
                          ? `${item.label} (suggested)`
                          : item.sublabel
                            ? `${item.label}: ${item.sublabel}`
                            : item.label
                      }
                      title={item.sublabel ?? item.label}
                      className={cn(
                        'size-full flex items-center justify-center rounded-full outline-none',
                        live.has(item.id)
                          ? colors.iconLive
                          : lit
                            ? colors.iconActive
                            : colors.iconIdle,
                      )}
                    >
                      <Icon style={{ height: iconSize, width: iconSize }} />
                    </ContextMenu.Item>
                  );
                })}
              </ContextMenu.Popup>
            </ContextMenu.Positioner>
          </ContextMenu.Portal>
        )}
      </AnimatePresence>
    </ContextMenu.Root>
  );
}

/** The anchor's box now (an Element, a ref to one, a virtual element, or a function returning one of those). */
function anchorRect(anchor: RadialMenuAnchor): DOMRect | null {
  const a = (typeof anchor === 'function' ? anchor() : anchor) as
    | Element
    | { current: Element | null }
    | { getBoundingClientRect: () => DOMRect }
    | null
    | undefined;
  if (!a) return null;
  if ('current' in a) return a.current?.getBoundingClientRect() ?? null;
  return a.getBoundingClientRect();
}

/**
 * The read-only ring with an anchor: portalled to the body in a fixed layer centred on the anchor's box, re-measured
 * every animation frame while it is mounted (written straight to the style, no re-render).
 */
function AnchoredLayer({
  anchor,
  size,
  className,
  children,
}: {
  anchor: RadialMenuAnchor;
  size: number;
  className?: string;
  children: React.ReactNode;
}) {
  const layer = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    let raf = 0;
    const place = () => {
      const r = anchorRect(anchor);
      const el = layer.current;
      if (el && r) {
        el.style.transform = `translate(${r.left + r.width / 2 - size / 2}px, ${r.top + r.height / 2 - size / 2}px)`;
      }
      raf = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(raf);
  }, [anchor, size]);
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      ref={layer}
      className={cn('pointer-events-none fixed left-0 top-0', className)}
      style={{ width: size, height: size }}
    >
      {children}
    </div>,
    document.body,
  );
}

export { RadialMenu, type RadialMenuProps, type MenuItem as RadialMenuItem };
