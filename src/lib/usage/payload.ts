/**
 * The trimmed record of what a model call was sent and what it returned, for the admin's payload view.
 *
 * Full prompts run to tens of KB (a blueprint system prompt alone is ~20 KB) and a log row is written for every call,
 * so each text keeps only its head and tail (where the instructions and the actual question are), each string is
 * capped, and the whole payload is shrunk until it fits PAYLOAD_MAX. Audio never reaches it (only its size), and
 * anything shaped like a key or token is redacted before it is stored.
 */
import type { LanguageModelMiddleware } from "ai";

/** The provider-level call types, reached through `ai` (the provider package is not a direct dependency). */
type WrapGenerate = Parameters<NonNullable<LanguageModelMiddleware["wrapGenerate"]>>[0];
export type CallOptions = WrapGenerate["params"];
type Content = Awaited<ReturnType<WrapGenerate["doGenerate"]>>["content"];

/** One string field, before the whole payload is fitted. */
const FIELD_MAX = 3_000;
/** The whole payload, as JSON. */
const PAYLOAD_MAX = 8_000;

export type UsagePayload = Record<string, unknown>;

const SECRETS: [RegExp, string][] = [
  [/data:[\w/+.-]+;base64,[A-Za-z0-9+/=]+/g, "[base64 data]"],
  [/\b(sk|pk|rk)-[A-Za-z0-9_-]{16,}/g, "[redacted key]"],
  [/\bvck_[A-Za-z0-9_-]{16,}/g, "[redacted key]"],
  [/\bls(v2)?_[A-Za-z0-9_-]{20,}/g, "[redacted key]"],
  [/\bAKIA[0-9A-Z]{16}\b/g, "[redacted key]"],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, "Bearer [redacted]"],
  [/\b(api[_-]?key|secret|password|access[_-]?token|auth[_-]?token)(["'\s]*[:=]\s*["']?)(?!\[)[^\s"',}]{8,}/gi, "$1$2[redacted]"],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, "[redacted jwt]"],
];

export function redact(text: string): string {
  let out = text;
  for (const [re, by] of SECRETS) out = out.replace(re, by);
  return out;
}

/** Head and tail of a long text with the size of the cut in between; the head is where instructions start, the tail where the question ends. */
export function clip(text: string, max = FIELD_MAX): string {
  const clean = redact(text);
  if (clean.length <= max) return clean;
  const head = Math.floor(max * 0.6);
  const tail = max - head;
  return `${clean.slice(0, head)}\n… [${clean.length - max} chars cut] …\n${clean.slice(-tail)}`;
}

function textOf(parts: { type: string; text?: string }[] | string): string {
  if (typeof parts === "string") return parts;
  return parts.map((p) => (p.type === "text" || p.type === "reasoning" ? (p.text ?? "") : `[${p.type}]`)).join("\n");
}

/** The request side of a language model call: system, the last user turn, the shape of the conversation, the tools offered. */
export function promptPayload(params: CallOptions): UsagePayload {
  const prompt = params.prompt ?? [];
  const system = prompt.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const lastUser = [...prompt].reverse().find((m) => m.role === "user");
  const conversation = prompt.filter((m) => m.role !== "system");
  return {
    ...(system ? { system: clip(system) } : {}),
    ...(lastUser ? { prompt: clip(textOf(lastUser.content)) } : {}),
    messageCount: conversation.length,
    // Every earlier turn in brief, so a repair round or a long chat shows its shape without the full text.
    ...(conversation.length > 1
      ? {
          messages: conversation.slice(-12).map((m) => ({
            role: m.role,
            text: clip(
              m.content.map((p) => ("text" in p && typeof p.text === "string" ? p.text : "toolName" in p ? `[${p.type} ${p.toolName}]` : `[${p.type}]`)).join(" "),
              400,
            ),
          })),
        }
      : {}),
    ...(params.tools?.length ? { tools: params.tools.map((t) => t.name) } : {}),
    ...(params.temperature !== undefined ? { temperature: params.temperature } : {}),
    ...(params.responseFormat?.type === "json" ? { responseFormat: "json" } : {}),
  };
}

export type ToolCallSummary = { name: string; input: string };

/** The reply side: text, and the tools the model chose to call with the head of their input. */
export function responsePayload(text: string, toolCalls: ToolCallSummary[], finishReason?: string): UsagePayload {
  return {
    ...(text ? { response: clip(text) } : {}),
    ...(toolCalls.length ? { toolCalls: toolCalls.slice(0, 10).map((c) => ({ name: c.name, input: clip(c.input, 600) })) } : {}),
    ...(finishReason ? { finishReason } : {}),
  };
}

export function contentText(content: Content): { text: string; toolCalls: ToolCallSummary[] } {
  const text = content.flatMap((c) => (c.type === "text" ? [c.text] : [])).join("");
  const toolCalls = content.flatMap((c) => (c.type === "tool-call" ? [{ name: c.toolName, input: c.input }] : []));
  return { text, toolCalls };
}

/**
 * Fits a payload under PAYLOAD_MAX by re-clipping its strings tighter until it fits. Values are only ever cut,
 * never dropped, so every section the view shows is still there.
 */
export function fitPayload(payload: UsagePayload): UsagePayload {
  let out = payload;
  for (let max = FIELD_MAX; JSON.stringify(out).length > PAYLOAD_MAX && max >= 100; max = Math.floor(max / 2)) {
    out = shrink(payload, max) as UsagePayload;
  }
  return out;
}

function shrink(value: unknown, max: number): unknown {
  if (typeof value === "string") return value.length > max ? clip(value, max) : value;
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => shrink(v, max));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shrink(v, max)]));
  return value;
}
