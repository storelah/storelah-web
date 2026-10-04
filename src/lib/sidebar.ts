/**
 * Whether the computer sidebar is collapsed, remembered per browser in a cookie rather than localStorage: the layout
 * reads it on the server and renders the right width from the first paint, so a collapsed sidebar never opens and
 * then snaps shut on load. Read by the layout, written by AppShell.
 */
export const SIDEBAR_COOKIE = "sidebar";
export const SIDEBAR_COLLAPSED = "collapsed";

/** Expanded and collapsed widths; the content beside it, and the floating record button, follow --sidebar-w. */
export const SIDEBAR_WIDTH = { open: "16rem", collapsed: "4.5rem" } as const;

