/**
 * How much text one request may send to the builder's models: a cap on cost per call and on what a crafted request
 * can stuff into a prompt. Shared by the routes (which refuse more) and the inputs (which stop typing at it).
 */

/** One-shot app description (POST /api/apps/generate) and a designed view's request (POST .../views/design). */
export const MAX_PROMPT_CHARS = 2000;
export const PROMPT_TOO_LONG = `That is too long. Keep it under ${MAX_PROMPT_CHARS.toLocaleString("en-US")} characters.`;

/** One message to the Build chat (POST /api/build). */
export const MAX_CHAT_MESSAGE_CHARS = 4000;
export const CHAT_MESSAGE_TOO_LONG = `That message is too long. Keep it under ${MAX_CHAT_MESSAGE_CHARS.toLocaleString("en-US")} characters.`;

/** A typed answer to one of the chat's question cards. */
export const MAX_CHAT_ANSWER_CHARS = 1000;

/** Messages from the person in one Build conversation; past it they start a new one. */
export const MAX_CHAT_TURNS = 40;
export const CHAT_TOO_LONG = "This conversation is long enough. Start a new one to keep going.";
