/**
 * How much text one request may send to the builder's models: a cap on cost per call and on what a crafted request
 * can stuff into a prompt. Shared by the web routes (which refuse more), the web inputs and the Expo app's inputs
 * (which stop typing at it). Pure constants, so the web and the app cannot drift apart.
 */

/** One-shot app description (POST /api/apps/generate) and a designed view's request (POST .../views/design). */
export const MAX_PROMPT_CHARS = 2000;
export const PROMPT_TOO_LONG = `That is too long. Keep it under ${MAX_PROMPT_CHARS.toLocaleString("en-US")} characters.`;

/** The shortest designed view request worth sending (POST .../views/design answers 400 below it, after trimming). */
export const MIN_DESIGN_REQUEST_CHARS = 4;

/** One message to the Build chat (POST /api/build). */
export const MAX_CHAT_MESSAGE_CHARS = 4000;
export const CHAT_MESSAGE_TOO_LONG = `That message is too long. Keep it under ${MAX_CHAT_MESSAGE_CHARS.toLocaleString("en-US")} characters.`;

/** A typed answer to one of the chat's question cards. */
export const MAX_CHAT_ANSWER_CHARS = 1000;

/** Messages from the person in one Build conversation; past it they start a new one. */
export const MAX_CHAT_TURNS = 40;
export const CHAT_TOO_LONG = "This conversation is long enough. Start a new one to keep going.";

/**
 * What one Build chat turn may send to and take from the model (src/app/api/build/route.ts), so a long conversation or
 * a runaway reply cannot burn tokens: the saved history is trimmed to its most recent MAX_CONTEXT_TURNS turns and
 * about MAX_CONTEXT_CHARS characters (roughly a quarter as many tokens) before it goes to the model
 * (build-history.ts modelWindow); each model step writes at most MAX_CHAT_OUTPUT_TOKENS; a turn takes at most
 * MAX_CHAT_STEPS steps (a step is one model call: a reply, or a tool call and what follows it).
 */
export const MAX_CONTEXT_TURNS = 12;
export const MAX_CONTEXT_CHARS = 60_000;
export const MAX_CHAT_OUTPUT_TOKENS = 8192;
export const MAX_CHAT_STEPS = 6;

/** A message sent while the person's previous reply is still running (replyGate in build-history.ts). */
export const CHAT_BUSY = "The builder is still answering your last message. Wait for it to finish.";
