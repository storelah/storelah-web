/**
 * The Build chat's history is the server's, never the browser's: POST /api/build loads the saved conversation
 * (src/lib/conversations.ts) and takes only the newest message from the request, through nextHistory() here. So a
 * crafted request cannot put words in the assistant's mouth, forge tool results (an "agreed" structure), or send an
 * arbitrarily long history to the model. Pure: unit-tested in agent/tests/build-history.test.ts.
 *
 * The newest message is one of two things:
 *  - the person's next message: role "user", text only, at most MAX_CHAT_MESSAGE_CHARS, at most MAX_CHAT_TURNS of them
 *    per conversation;
 *  - their answer to a question card (ask_preference, a client-side tool): the saved last assistant message (same id)
 *    with that tool call's output filled in. Only the output of a question still waiting for one is taken from it, as
 *    a string of at most MAX_CHAT_ANSWER_CHARS; everything else comes from the saved copy.
 *
 * On top of that, per turn: modelWindow() trims what the model is shown to the recent turns, and replyGate() lets one
 * reply run at a time per person (so a double send is refused while the first reply runs, and a retry after a failed or
 * stopped reply goes through). The route caps output tokens and steps (prompt-limits.ts) and counts the turn against
 * the Build quota. replyResponse() sends the reply and runs it to its end even when the person leaves mid-reply.
 */
import { randomUUID } from "node:crypto";
import { consumeStream, createUIMessageStreamResponse, type UIMessageChunk } from "ai";
import type { BuildChatMessage } from "./build-chat";
import {
  CHAT_BUSY,
  CHAT_MESSAGE_TOO_LONG,
  CHAT_TOO_LONG,
  MAX_CHAT_ANSWER_CHARS,
  MAX_CHAT_MESSAGE_CHARS,
  MAX_CHAT_TURNS,
  MAX_CONTEXT_CHARS,
  MAX_CONTEXT_TURNS,
} from "./prompt-limits";

export type NextHistory = { ok: true; messages: BuildChatMessage[] } | { ok: false; status: 400 | 409; error: string };

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The saved history plus the newest message, or why the request is refused. */
export function nextHistory(saved: BuildChatMessage[], incoming: unknown, newId: () => string = randomUUID): NextHistory {
  if (!isObject(incoming) || !Array.isArray(incoming.parts)) return { ok: false, status: 400, error: "Send a message." };
  if (incoming.role === "user") return userMessage(saved, incoming, incoming.parts, newId);
  if (incoming.role === "assistant") return answered(saved, incoming, incoming.parts);
  return { ok: false, status: 400, error: "Send a message." };
}

function userMessage(saved: BuildChatMessage[], incoming: Record<string, unknown>, parts: unknown[], newId: () => string): NextHistory {
  const text = parts
    .map((p) => (isObject(p) && p.type === "text" && typeof p.text === "string" ? p.text : ""))
    .join("\n")
    .trim();
  if (!text) return { ok: false, status: 400, error: "Send a message." };
  if (text.length > MAX_CHAT_MESSAGE_CHARS) return { ok: false, status: 400, error: CHAT_MESSAGE_TOO_LONG };
  if (saved.filter((m) => m.role === "user").length >= MAX_CHAT_TURNS) return { ok: false, status: 400, error: CHAT_TOO_LONG };
  // The browser's id is kept (the chat matches its own copy by it) unless it is malformed or already used.
  const id = typeof incoming.id === "string" && ID.test(incoming.id) && !saved.some((m) => m.id === incoming.id) ? incoming.id : newId();
  return { ok: true, messages: [...saved, { id, role: "user", parts: [{ type: "text", text }] }] };
}

function answered(saved: BuildChatMessage[], incoming: Record<string, unknown>, parts: unknown[]): NextHistory {
  const last = saved.at(-1);
  const stale: NextHistory = { ok: false, status: 409, error: "This conversation changed. Reload the page to see it." };
  if (!last || last.role !== "assistant" || last.id !== incoming.id) return stale;
  const outputs = new Map<string, string>();
  for (const p of parts) {
    if (isObject(p) && p.type === "tool-ask_preference" && p.state === "output-available" && typeof p.toolCallId === "string" && typeof p.output === "string") {
      outputs.set(p.toolCallId, p.output.slice(0, MAX_CHAT_ANSWER_CHARS));
    }
  }
  let filled = 0;
  const merged = last.parts.map((p) => {
    if (p.type !== "tool-ask_preference" || p.state !== "input-available") return p;
    const output = outputs.get(p.toolCallId);
    if (output === undefined) return p;
    filled++;
    return { ...p, state: "output-available" as const, output };
  });
  if (filled === 0) return stale;
  return { ok: true, messages: [...saved.slice(0, -1), { ...last, parts: merged }] };
}

/** Roughly how much a message weighs in the prompt: its JSON (text, tool inputs and outputs). */
const weight = (m: BuildChatMessage) => JSON.stringify(m.parts).length;

/**
 * The part of the history the model is shown this turn: the most recent `maxTurns` turns (a turn starts at one of the
 * person's messages) that fit in about `maxChars`, so the cost of a turn stops growing with the conversation. It
 * always starts at a person's message, so a tool call is never cut from its result, and always keeps the current turn
 * however long it is (its own size is capped by MAX_CHAT_MESSAGE_CHARS and the output cap). `dropped` counts the
 * messages left out; the whole history is still saved and still shown to the person.
 */
export function modelWindow(messages: BuildChatMessage[], maxTurns = MAX_CONTEXT_TURNS, maxChars = MAX_CONTEXT_CHARS): { messages: BuildChatMessage[]; dropped: number } {
  let start = messages.length;
  let turns = 0;
  let size = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    size += weight(messages[i]);
    if (messages[i].role !== "user") continue;
    // messages[i..] is a whole number of turns: take it while it fits (the newest turn always).
    if (turns > 0 && (turns + 1 > maxTurns || size > maxChars)) break;
    turns++;
    start = i;
  }
  // No message from the person at all (never the case in a saved chat): nothing to cut at, so all of it.
  if (turns === 0) return { messages, dropped: 0 };
  return { messages: messages.slice(start), dropped: start };
}

/**
 * One Build chat reply at a time per person, in this process: a second message while a reply is still being written
 * (two tabs, a client firing in a loop) is refused instead of running a second turn on the same history. A reply that
 * never released (a crashed stream) stops counting after `staleMs`; when it ends after that, its leave() does not free
 * the newer reply that took its place. Across replicas the burst limit (src/lib/rate-limit.ts) still caps how fast
 * turns can start.
 */
export function replyGate(staleMs: number) {
  type Hold = { since: number };
  const open = new Map<string, Hold>();
  return {
    /** A hold on `key` when it may start a reply now (pass it to leave() when the reply ends); null while one is running. */
    enter(key: string, now = Date.now()): Hold | null {
      const held = open.get(key);
      if (held && now - held.since < staleMs) return null;
      const hold = { since: now };
      open.set(key, hold);
      return hold;
    },
    /** Ends `hold`, unless it went stale and a newer reply holds `key` now. */
    leave(key: string, hold: Hold) {
      if (open.get(key) === hold) open.delete(key);
    },
    message: CHAT_BUSY,
  };
}

/**
 * The response for one reply. The reply runs to its end on the server even when the browser goes away (tab closed,
 * page refreshed): a copy of the stream is read here as well, so the person leaving does not cancel it. Without that
 * the reply's onEnd ran at the disconnect and saved a build_app call still in progress, while the tool went on to
 * create the app: the reopened conversation said the build stopped, with no "Open app", and the person built it again.
 */
export function replyResponse(stream: ReadableStream<UIMessageChunk>): Response {
  return createUIMessageStreamResponse({ stream, consumeSseStream: ({ stream: copy }) => void consumeStream({ stream: copy }) });
}
