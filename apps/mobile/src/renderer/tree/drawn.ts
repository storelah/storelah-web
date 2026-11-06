/**
 * The newest block catalogue this build draws: every block and action up to it has a view or a handler here
 * (`__tests__/renderer/tree/runtime.test.tsx` holds it to that). The build sends it as `x-catalogue`, so the server only
 * lists templates it can draw. It trails the shared `CATALOGUE_VERSION` while a vocabulary's phone views are on their
 * way, and rises with them.
 */
export const DRAWN_CATALOGUE = 3;
