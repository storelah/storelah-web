"use client";

/**
 * A browser-side note that a builder conversation was started or continued, so the sidebar's list can show it
 * straight away. The list itself is loaded on the server by the root layout, which a client navigation does not
 * re-render, and refreshing the home page mid-chat would remount the chat (it is keyed by conversation id). So the
 * chat announces the change instead, and the sidebar puts that conversation at the top until the next full load.
 */
const EVENT = "storelah:conversation";

/** `title` is left out when an existing conversation is continued: it keeps the title it has. */
export type ConversationTouch = { id: string; title?: string; at: number };

export function announceConversation(id: string, title?: string) {
  window.dispatchEvent(new CustomEvent<ConversationTouch>(EVENT, { detail: { id, title, at: Date.now() } }));
}

export function onConversation(cb: (touch: ConversationTouch) => void): () => void {
  const listener = (e: Event) => cb((e as CustomEvent<ConversationTouch>).detail);
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}

/** The same title the server stores (src/lib/conversations.ts titleOf): the first message, shortened. */
export function conversationTitle(text: string): string {
  const t = text.trim();
  return t.length > 80 ? `${t.slice(0, 77)}…` : t;
}
