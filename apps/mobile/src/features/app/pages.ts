// The app pages a swipe moves between (board v93, round 50: "let the user know they can swipe right to see their next
// app also, while keeping the back button to go home immediately too"). Pure: the order, where a swipe lands, when a
// drag is far or fast enough, and the hint the first page opened shows. `PageSwipe.tsx` and the band's dots use it.

/** An app as the band's dots and the swipe know it. */
export type PageApp = { slug: string; name: string };

/** How a drag that runs past the first or last app gives: a little, then springs back (`poc.html` pgd, 0.3). */
export const PAGE_EDGE_GIVE = 0.3;
/** A drag past this share of the page's width goes to the next app. */
export const PAGE_COMMIT_SHARE = 0.25;
/** Or a shorter one, past this many points, made faster than `PAGE_FLICK` points a millisecond. */
export const PAGE_FLICK_MIN = 40;
export const PAGE_FLICK = 0.5;
/** The page coming in slides this far as it fades in (`poc.html` render's "next" and "prev"). */
export const PAGE_ENTER_SHIFT = 64;
export const PAGE_ENTER_MS = 260;
/** How long the first page's "Swipe for To-do" stands before the dots take its place (`.abar-hint`, 2.6 s). */
export const PAGE_HINT_MS = 2600;
export const PAGE_HINT_FADE_MS = 400;

/** Where a drag goes: the app after (`next`, a drag to the left) or before (`prev`). */
export type PageDir = "next" | "prev";

/** The apps in the shelf's order (GET /api/apps' order, as Home's posters), each once. */
export function pageOrder(apps: readonly PageApp[] | undefined): PageApp[] {
  const seen = new Set<string>();
  const out: PageApp[] = [];
  for (const a of apps ?? []) {
    if (!a.slug || seen.has(a.slug)) continue;
    seen.add(a.slug);
    out.push({ slug: a.slug, name: a.name });
  }
  return out;
}

/** The app a swipe from `slug` lands on, or null past the first or last (or for an app not in the order). */
export function swipeTarget(order: readonly PageApp[], slug: string, dir: PageDir): PageApp | null {
  const at = order.findIndex((a) => a.slug === slug);
  if (at < 0) return null;
  return order[dir === "next" ? at + 1 : at - 1] ?? null;
}

/** The dots are shown, and a swipe can start, only with two apps or more and this one among them. */
export function swipes(order: readonly PageApp[], slug: string): boolean {
  return order.length > 1 && order.some((a) => a.slug === slug);
}

/**
 * Whether a drag that ended at `dx`, moving at `speed` points a millisecond as the finger lifted, goes to the next
 * app: past a quarter of the page's `width`, or 40 pt made fast. Where it would go has to exist (`swipeTarget`).
 */
export function commits(dx: number, width: number, speed: number): boolean {
  const far = Math.abs(dx) > width * PAGE_COMMIT_SHARE;
  const flick = Math.abs(dx) > PAGE_FLICK_MIN && speed > PAGE_FLICK;
  return far || flick;
}

/** What the first page opened says: "Swipe for To-do", the app after it, else the one before; none alone. */
export function hintWords(order: readonly PageApp[], slug: string): string | null {
  if (!swipes(order, slug)) return null;
  const near = swipeTarget(order, slug, "next") ?? swipeTarget(order, slug, "prev");
  return near ? `Swipe for ${near.name}` : null;
}

let hinted = false;

/** The hint shows once a launch, on the first app page opened (`poc.html` S.pageHinted): true the first time only. */
export function takeHint(): boolean {
  if (hinted) return false;
  hinted = true;
  return true;
}

/** For tests: the next page opened shows the hint again. */
export function resetHint(): void {
  hinted = false;
}

let entering: { slug: string; dir: PageDir } | null = null;

/** A swipe is going to `slug`: its page slides in from that side as it mounts. */
export function enterFrom(slug: string, dir: PageDir): void {
  entering = { slug, dir };
}

/** How `slug`'s page comes in, once: from a swipe's side, or null (pushed, deep-linked: the stack's own move). */
export function takeEntry(slug: string): PageDir | null {
  if (entering?.slug !== slug) return null;
  const dir = entering.dir;
  entering = null;
  return dir;
}
