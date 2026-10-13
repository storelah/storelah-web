"use client";

/**
 * A browser-side note that a builder conversation was started or continued, for a list of conversations on screen
 * beside the chat to show it straight away (refreshing mid-chat would remount the chat, which is keyed by conversation
 * id). Nothing listens at the moment: the conversations are on their own page (/chats), rendered fresh on each visit.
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
