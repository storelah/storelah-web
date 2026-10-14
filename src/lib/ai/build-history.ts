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
 */
import { randomUUID } from "node:crypto";
import type { BuildChatMessage } from "./build-chat";
import { CHAT_MESSAGE_TOO_LONG, CHAT_TOO_LONG, MAX_CHAT_ANSWER_CHARS, MAX_CHAT_MESSAGE_CHARS, MAX_CHAT_TURNS } from "./prompt-limits";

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
