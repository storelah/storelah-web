/**
 * The push hook (docs/architecture/notifications.md, "Push"): where a stored notice would go out to the person's phone.
 * Nothing is sent yet. The scheduled job (./tick.ts) calls the hook once for each notice it has just written, after its
 * transaction commits, so only a line that passed the dedupe, the caps and quiet hours ever reaches it, and a push can
 * never go out for a line that was rolled back.
 *
 * Sending would add: a table of each signed-in device's Expo push token (registered by the phone after it asks), a hook
 * that posts the notice's `text` with the app's name as its title to Expo's push service, and a tap that opens the app.
 * A failed send is logged and never retried into a second line: Notifications already holds it.
 */

/** A notice as the job wrote it. */
export type StoredNotice = { id: string; tenantId: string; appId: string; kind: string; text: string };

export type PushHook = (notice: StoredNotice) => Promise<void>;

/** Today's hook: sends nothing. */
export const noPush: PushHook = async () => {};
